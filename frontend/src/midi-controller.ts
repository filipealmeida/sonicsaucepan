import type { AppSettings, MidiConnectionStatus, MidiPortOption } from "./app-state";
import { collectWebMidiPorts, normalizeMidiPortName, resolveMidiOutput, type MidiAccessLike } from "./midi-ports";
import type { NativeMidiPlugin } from "./plugins/native-midi";

type MidiBackend = "web" | "native";
type MidiNavigator = { requestMIDIAccess?: (options?: { sysex?: boolean }) => Promise<MidiAccessLike> };

type MidiControllerOptions = {
  native: NativeMidiPlugin;
  navigator: MidiNavigator;
  prefersNative: () => boolean;
  getSettings: () => AppSettings;
  updatePorts: (ports: MidiPortOption[]) => void;
  log: (message: string) => void;
  reportError: (error: unknown) => void;
  reportAvailable: () => void;
  connectionChanged: (status: MidiConnectionStatus, message: string) => void;
  setTimeout: (callback: () => void, delay: number) => number;
};

const WEB_MIDI_UNAVAILABLE_STATUS = "Web MIDI unavailable. Use HTTPS or localhost in a MIDI-capable browser, allow MIDI in site permissions, then reconnect. Local audio remains available.";
const NATIVE_MIDI_UNAVAILABLE_STATUS = "Native Android MIDI unavailable. Use a device with Android MIDI support, connect a USB MIDI instrument, then reconnect. Local audio remains available.";
const MIDI_PERMISSION_DENIED_STATUS = "MIDI permission denied. Allow MIDI in this site's browser permissions, then choose Connect / refresh outputs. Local audio remains available.";
const MIDI_NO_OUTPUTS_STATUS = "No MIDI outputs found. Connect a MIDI instrument or enable a virtual MIDI output, then choose Refresh outputs. Local audio remains available.";
const MIDI_DISCONNECTED_STATUS = "MIDI output disconnected. Reconnect the instrument, then choose Refresh outputs. Local audio remains available.";

export function resolveConfiguredMidiPortName(settings: AppSettings): string {
  return settings.midiPorts.find((port) => port.id === settings.midiPortId)?.name ?? settings.midiPortId;
}

export function createMidiController(options: MidiControllerOptions) {
  let access: MidiAccessLike | null = null;
  let backend: MidiBackend | null = null;
  let hadOutputs = false;
  let listenerBound = false;
  let listenerHandle: Awaited<ReturnType<NativeMidiPlugin["addListener"]>> | null = null;

  async function ensureAccess(): Promise<void> {
    if (options.prefersNative()) {
      if (backend === "native") return;
      try {
        const availability = await options.native.isSupported();
        if (!availability.supported) {
          options.log("[midi] Native Android MIDI bridge is unavailable");
          setConnectionState("unavailable", NATIVE_MIDI_UNAVAILABLE_STATUS);
          throw new Error(NATIVE_MIDI_UNAVAILABLE_STATUS);
        }
        backend = "native";
        options.log("[midi] Native Android MIDI bridge ready");
        return;
      } catch (error) {
        options.log(`[midi] Native MIDI initialization failed: ${error instanceof Error ? error.message : String(error)}`);
        if (getLastConnectionStatus() !== "unavailable") {
          setConnectionState("unavailable", `Native Android MIDI unavailable: ${error instanceof Error ? error.message : String(error)}. Check Android MIDI support, then retry. Local audio remains available.`);
        }
        throw error;
      }
    }

    if (access) {
      backend = "web";
      return;
    }
    if (!options.navigator.requestMIDIAccess) {
      options.log("[midi] navigator.requestMIDIAccess is unavailable in this browser");
      setConnectionState("unavailable", WEB_MIDI_UNAVAILABLE_STATUS);
      throw new Error(WEB_MIDI_UNAVAILABLE_STATUS);
    }
    setConnectionState("permission-pending", "Waiting for MIDI permission...");
    try {
      try {
        access = await options.navigator.requestMIDIAccess({ sysex: false });
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        access = await options.navigator.requestMIDIAccess();
      }
      backend = "web";
      options.log("[midi] MIDI access granted");
    } catch (error) {
      options.log(`[midi] MIDI access failed: ${error instanceof Error ? error.message : String(error)}`);
      const denied = error instanceof DOMException
        ? error.name === "NotAllowedError" || error.name === "SecurityError"
        : error instanceof Error && /permission|denied/i.test(error.message);
      setConnectionState(
        denied ? "permission-denied" : "unavailable",
        denied ? MIDI_PERMISSION_DENIED_STATUS : `Unable to access Web MIDI: ${error instanceof Error ? error.message : String(error)}. Check browser support and permissions, then retry. Local audio remains available.`,
      );
      throw error;
    }
  }

  async function refresh(): Promise<boolean> {
    try {
      await ensureAccess();
      let ports: MidiPortOption[];
      if (backend === "native") {
        const response = await options.native.listOutputs();
        ports = response.ports.map((port) => ({ id: port.id, name: normalizeMidiPortName(port.name, port.id) }));
      } else {
        if (!access) throw new Error("Web MIDI connection lost");
        ports = collectWebMidiPorts(access);
      }
      options.updatePorts(ports);
      options.log(`[midi] Refreshed ${ports.length} MIDI output port${ports.length === 1 ? "" : "s"}`);
      if (ports.length === 0) {
        const status = hadOutputs ? "disconnected" : "no-outputs";
        const message = hadOutputs ? MIDI_DISCONNECTED_STATUS : MIDI_NO_OUTPUTS_STATUS;
        setConnectionState(status, message);
        hadOutputs = false;
        return false;
      }
      hadOutputs = true;
      if (!listenerBound) {
        if (backend === "native") {
          listenerHandle = await options.native.addListener("portsChanged", () => { void refresh(); });
          listenerBound = true;
        } else if (access) {
          access.onstatechange = () => { void refresh(); };
          listenerBound = true;
        }
      }
      options.reportAvailable();
      setConnectionState("connected", "MIDI connected. MIDI outputs are ready to use.");
      return true;
    } catch (error) {
      if (!["permission-denied", "unavailable"].includes(getLastConnectionStatus())) {
        setConnectionState("disconnected", `MIDI connection failed: ${error instanceof Error ? error.message : String(error)}. Reconnect or check permissions, then choose Refresh outputs. Local audio remains available.`);
      }
      return false;
    }
  }

  let lastConnectionStatus: MidiConnectionStatus = "off";
  function getLastConnectionStatus(): MidiConnectionStatus {
    return lastConnectionStatus;
  }
  function setConnectionState(status: MidiConnectionStatus, message: string): void {
    lastConnectionStatus = status;
    options.connectionChanged(status, message);
  }

  async function send(portId: string, data: number[], timestamp?: number): Promise<void> {
    if (backend === "native") {
      await options.native.send({ portId, data });
      return;
    }
    const output = resolveMidiOutput(access, portId);
    if (!output) throw new Error(`MIDI port not found: ${portId}`);
    output.send(data, timestamp);
  }

  function sendTimedNotes(midiNotes: number[], channel: number, sustainMs: number, velocity = 96, label = "MIDI", startTime?: number): void {
    const settings = options.getSettings();
    if (!settings.midiEnabled || !settings.midiPortId) return;
    if (!backend || (backend === "web" && !access)) {
      options.reportError(new Error("Connection lost"));
      return;
    }
    if (backend === "web" && !resolveMidiOutput(access, settings.midiPortId)) {
      options.reportError(new Error(`Port not found: ${settings.midiPortId}`));
      return;
    }
    if (midiNotes.length === 0) return;
    const zeroBasedChannel = Math.min(16, Math.max(1, channel)) - 1;
    const noteOn = 0x90 + zeroBasedChannel;
    const noteOff = 0x80 + zeroBasedChannel;
    const portName = resolveConfiguredMidiPortName(settings);
    options.log(`[midi] ch${zeroBasedChannel + 1} ${label} notes=[${midiNotes.join(',')}] port=${portName}`);
    const delay = startTime === undefined ? 0 : Math.max(0, startTime - performance.now());
    const play = () => midiNotes.forEach((note) => {
      void send(settings.midiPortId, [noteOn, note, Math.min(127, Math.max(1, Math.round(velocity)))],
        backend === "web" ? startTime : undefined).catch(options.reportError);
    });
    if (backend === "native" && delay > 0) options.setTimeout(play, delay);
    else play();
    options.setTimeout(() => {
      midiNotes.forEach((note) => {
        void send(settings.midiPortId, [noteOff, note, 0]).catch(options.reportError);
      });
    }, delay + Math.max(100, sustainMs - 80));
  }

  function sendArpeggiatedNotes(midiNotes: number[], channel: number, sustainMs: number, velocity = 96, label = "MIDI", startTime?: number): void {
    if (midiNotes.length === 0) return;
    const stepMs = sustainMs / midiNotes.length;
    const noteMs = stepMs * 0.9;
    midiNotes.forEach((note, index) => {
      if (startTime !== undefined) {
        sendTimedNotes([note], channel, noteMs + 80, velocity, `${label} arpeggio`, startTime + stepMs * index);
        return;
      }
      const sendNote = () => sendTimedNotes([note], channel, noteMs + 80, velocity, `${label} arpeggio`);
      if (index === 0) sendNote();
      else options.setTimeout(sendNote, stepMs * index);
    });
  }

  return {
    get backend() { return backend; },
    setOff: () => setConnectionState("off", "MIDI is off. Local audio remains available."),
    refresh,
    send,
    sendTimedNotes,
    sendArpeggiatedNotes,
  };
}
