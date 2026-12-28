import type { AppSettings, EffectRack } from "./app-state";
import { normalizeCentralTone } from "./chord-catalog";
import { BASS_PRESET_LABELS } from "./setting-options";
import { normalizeWaveform, normalizeTimeSignature, normalizeMetronomeSound, normalizeBassPreset, normalizeBpm, normalizeSwing, normalizeHumanizeAmount, normalizeAccentStrength, normalizeLayerWidth, normalizeBeatsPerChord } from "./settings-logic";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createSettingsPanelBindings({ getSettings, updateSettings, selectStyle, refreshMidi, setMidiOff, appendDebugLog, resetAll }: {
  getSettings: () => AppSettings;
  updateSettings: (patch: Partial<AppSettings>, status?: string) => void;
  selectStyle: (styleId: string) => void;
  refreshMidi: () => Promise<boolean>;
  setMidiOff: () => void;
  appendDebugLog: (message: string) => void;
  resetAll: () => void;
}) {
  function bindAppMenuPanel(shell: HTMLElement): void {
    shell.querySelector<HTMLButtonElement>("button[data-app-menu-action='reset-all']")?.addEventListener("click", resetAll);
    shell.querySelectorAll<HTMLElement>("[data-app-menu-action='close']").forEach((element) => {
      element.addEventListener("click", () => updateSettings({ showAppMenuPanel: false }, "App menu closed"));
    });
    shell.querySelector<HTMLSelectElement>("select[data-app-menu-setting='chord-style']")?.addEventListener("change", (event) => {
      selectStyle((event.currentTarget as HTMLSelectElement).value);
    });
    shell.querySelector<HTMLInputElement>("input[data-app-menu-setting='always-play-chords']")?.addEventListener("change", (event) => {
      const checked = (event.currentTarget as HTMLInputElement).checked;
      updateSettings({ alwaysPlayChords: checked }, checked ? "Always play chords on" : "Always play chords off");
    });
    shell.querySelector<HTMLInputElement>("input[data-app-menu-setting='show-context-help']")?.addEventListener("change", (event) => {
      const checked = (event.currentTarget as HTMLInputElement).checked;
      updateSettings({ showContextHelp: checked }, checked ? "Help and hints shown" : "Help and hints hidden");
    });
    shell.querySelector<HTMLInputElement>("input[data-app-menu-setting='debug-footer']")?.addEventListener("change", (event) => {
      const checked = (event.currentTarget as HTMLInputElement).checked;
      updateSettings({ debugFooterEnabled: checked, debugFooterCollapsed: false }, checked ? "Debug console enabled" : "Debug console disabled");
    });
  }

  function bindSettingsPanel(shell: HTMLElement): void {
    shell.querySelectorAll<HTMLElement>("[data-settings-action='close']").forEach((element) => {
      element.addEventListener("click", () => {
        updateSettings({ showPanel: false }, "Settings closed");
      });
    });

    const toneSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='central-tone']");
    toneSelect?.addEventListener("change", () => {
      updateSettings({ centralTone: normalizeCentralTone(toneSelect.value) }, `Central tone set to ${toneSelect.value}`);
    });

    const midiEnabledToggle = shell.querySelector<HTMLInputElement>("input[data-setting='midi-enabled']");
    const connectMidi = async () => {
      updateSettings({ midiEnabled: true }, "Connecting to MIDI...");
      if (!await refreshMidi()) return;
      const latest = getSettings();
      appendDebugLog(`[midi] MIDI enabled with port ${latest.midiPortId || "(first available)"}`);
      updateSettings({ midiEnabled: true }, "MIDI enabled");
    };
    midiEnabledToggle?.addEventListener("change", async () => {
      const enabled = midiEnabledToggle.checked;
      if (!enabled) {
        appendDebugLog("[midi] MIDI disabled by user");
        updateSettings({ midiEnabled: false }, "MIDI disabled");
        setMidiOff();
        return;
      }

      await connectMidi();
    });
    shell.querySelector<HTMLButtonElement>("button[data-midi-action='refresh']")?.addEventListener("click", () => {
      void connectMidi();
    });

    const midiPortSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='midi-port']");
    midiPortSelect?.addEventListener("change", () => {
      updateSettings({ midiPortId: midiPortSelect.value }, "MIDI port updated");
    });

    const progressionMidiChannelSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='progression-midi-channel']");
    progressionMidiChannelSelect?.addEventListener("change", () => {
      const channel = clamp(Number(progressionMidiChannelSelect.value) || 1, 1, 16);
      updateSettings({ midiChannel: channel, progressionMidiChannel: channel }, `Progression MIDI channel set to ${channel}`);
    });
    const performMidiChannelSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='perform-midi-channel']");
    performMidiChannelSelect?.addEventListener("change", () => {
      const channel = clamp(Number(performMidiChannelSelect.value) || 3, 1, 16);
      updateSettings({ performMidiChannel: channel }, `Perform MIDI channel set to ${channel}`);
    });
    const drumsMidiChannelSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='drums-midi-channel']");
    drumsMidiChannelSelect?.addEventListener("change", () => {
      const channel = clamp(Number(drumsMidiChannelSelect.value) || 10, 1, 16);
      updateSettings({ drumsMidiChannel: channel }, `Drums / metronome MIDI channel set to ${channel}`);
    });
    const bassMidiChannelSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='bass-midi-channel']");
    bassMidiChannelSelect?.addEventListener("change", () => {
      const channel = clamp(Number(bassMidiChannelSelect.value) || 2, 1, 16);
      updateSettings({ bassMidiChannel: channel }, `Bass MIDI channel set to ${channel}`);
    });

    const debugToggle = shell.querySelector<HTMLInputElement>("input[data-setting='debug-footer-enabled']");
    debugToggle?.addEventListener("change", () => {
      const enabled = debugToggle.checked;
      updateSettings({ debugFooterEnabled: enabled }, enabled ? "Debug footer enabled" : "Debug footer disabled");
    });

    const alwaysPlayToggle = shell.querySelector<HTMLInputElement>("input[data-setting='always-play-chords']");
    alwaysPlayToggle?.addEventListener("change", () => {
      const enabled = alwaysPlayToggle.checked;
      updateSettings({ alwaysPlayChords: enabled }, enabled ? "Always play chords on" : "Always play chords off");
    });
  }

  function bindPerformPanel(shell: HTMLElement): void {
    shell.querySelectorAll<HTMLElement>("[data-perform-action='close']").forEach((element) => {
      element.addEventListener("click", () => {
        updateSettings({ showPerformPanel: false }, "Sound closed");
      });
      shell.querySelectorAll<HTMLElement>("[data-effects-action='close']").forEach((element) => {
        element.addEventListener("click", () => updateSettings({ showEffectsPanel: false }, "Effects closed"));
      });
      shell.querySelectorAll<HTMLElement>("[data-equalizer-action='close']").forEach((element) => {
        element.addEventListener("click", () => updateSettings({ showEqualizerPanel: false }, "Equalizer closed"));
      });
      shell.querySelectorAll<HTMLInputElement>("[data-equalizer-band]").forEach((input) => {
        input.addEventListener("input", () => {
          const band = input.dataset.equalizerBand;
          if (band !== "low" && band !== "mid" && band !== "high") return;
          const value = Number(input.value);
          if (!Number.isFinite(value)) return;
          const gain = clamp(value, -12, 12);
          const label = shell.querySelector<HTMLElement>(`[data-equalizer-value='${band}']`);
          if (label) label.textContent = String(gain);
          updateSettings({ equalizer: { ...getSettings().equalizer, [band]: gain } });
        });
      });
      shell.querySelector<HTMLButtonElement>("[data-equalizer-action='reset']")?.addEventListener("click", () => {
        shell.querySelectorAll<HTMLInputElement>("[data-equalizer-band]").forEach((input) => {
          input.value = "0";
          const label = shell.querySelector<HTMLElement>(`[data-equalizer-value='${input.dataset.equalizerBand}']`);
          if (label) label.textContent = "0";
        });
        updateSettings({ equalizer: { low: 0, mid: 0, high: 0 } }, "Equalizer reset");
      });
    });

    shell.querySelector<HTMLSelectElement>("select[data-perform-setting='chord-style']")?.addEventListener("change", (event) => {
      selectStyle((event.currentTarget as HTMLSelectElement).value);
    });

    shell.querySelector<HTMLButtonElement>("[data-perform-action='toggle-bass']")?.addEventListener("click", () => {
      const bassEnabled = !getSettings().bassEnabled;
      updateSettings({ bassEnabled }, `Global bass ${bassEnabled ? "on" : "off"}`);
    });
    shell.querySelector<HTMLButtonElement>("[data-perform-action='toggle-metronome']")?.addEventListener("click", () => {
      const metronomeEnabled = !getSettings().metronomeEnabled;
      updateSettings({ metronomeEnabled }, `Metronome ${metronomeEnabled ? "on" : "off"}`);
    });
    const metronomeBeatSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='metronome-beat']");
    metronomeBeatSelect?.addEventListener("change", () => {
      const metronomeBeat = metronomeBeatSelect.value === "eighth" ? "eighth" : "quarter";
      updateSettings({ metronomeBeat }, `Metronome set to ${metronomeBeat} notes`);
    });
    const metronomeSoundSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='metronome-sound']");
    metronomeSoundSelect?.addEventListener("change", () => {
      const metronomeSound = normalizeMetronomeSound(metronomeSoundSelect.value);
      updateSettings({ metronomeSound }, `Metronome sound set to ${metronomeSoundSelect.selectedOptions[0].textContent}`);
    });

    const bpmInput = shell.querySelector<HTMLInputElement>("input[data-perform-setting='bpm']");
    const bpmLabel = shell.querySelector<HTMLElement>("[data-live-label='bpm']");
    bpmInput?.addEventListener("input", () => {
      const bpm = normalizeBpm(bpmInput.value);
      if (bpmLabel) {
        bpmLabel.textContent = `BPM (${bpm})`;
      }
      updateSettings({ bpm }, `Tempo set to ${bpm} BPM`);
    });

    const beatsPerChordSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='beats-per-chord']");
    beatsPerChordSelect?.addEventListener("change", () => {
      const beatsPerChord = normalizeBeatsPerChord(beatsPerChordSelect.value);
      updateSettings({ beatsPerChord }, `Beats per chord set to ${beatsPerChord}`);
    });

    const toneSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='central-tone']");
    toneSelect?.addEventListener("change", () => {
      updateSettings({ centralTone: normalizeCentralTone(toneSelect.value) }, `Central tone set to ${toneSelect.value}`);
    });

    const timeSignatureSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='time-signature']");
    timeSignatureSelect?.addEventListener("change", () => {
      const timeSignature = normalizeTimeSignature(timeSignatureSelect.value);
      updateSettings({ timeSignature }, `Time signature set to ${timeSignature}`);
    });

    const swingInput = shell.querySelector<HTMLInputElement>("input[data-perform-setting='swing']");
    const swingLabel = shell.querySelector<HTMLElement>("[data-live-label='swing']");
    swingInput?.addEventListener("input", () => {
      const swing = normalizeSwing(swingInput.value);
      if (swingLabel) {
        swingLabel.textContent = `Swing (${swing}%)`;
      }
      updateSettings({ swing }, `Swing set to ${swing}%`);
    });

    const humanizeInput = shell.querySelector<HTMLInputElement>("input[data-perform-setting='humanize-amount']");
    const humanizeLabel = shell.querySelector<HTMLElement>("[data-live-label='humanize-amount']");
    humanizeInput?.addEventListener("input", () => {
      const humanizeAmount = normalizeHumanizeAmount(humanizeInput.value);
      if (humanizeLabel) {
        humanizeLabel.textContent = `Humanize (${humanizeAmount}%)`;
      }
      updateSettings({ humanizeAmount }, `Humanize set to ${humanizeAmount}%`);
    });

    const accentInput = shell.querySelector<HTMLInputElement>("input[data-perform-setting='accent-strength']");
    const accentLabel = shell.querySelector<HTMLElement>("[data-live-label='accent-strength']");
    accentInput?.addEventListener("input", () => {
      const accentStrength = normalizeAccentStrength(accentInput.value);
      if (accentLabel) {
        accentLabel.textContent = `Accent Strength (${accentStrength}%)`;
      }
      updateSettings({ accentStrength }, `Accent strength set to ${accentStrength}%`);
    });

    const layerWidthInput = shell.querySelector<HTMLInputElement>("input[data-perform-setting='layer-width']");
    const layerWidthLabel = shell.querySelector<HTMLElement>("[data-live-label='layer-width']");
    layerWidthInput?.addEventListener("input", () => {
      const layerWidth = normalizeLayerWidth(layerWidthInput.value);
      if (layerWidthLabel) {
        layerWidthLabel.textContent = `Layer Width (${layerWidth}%)`;
      }
      updateSettings({ layerWidth }, `Layer width set to ${layerWidth}%`);
    });

    const waveformSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='waveform']");
    waveformSelect?.addEventListener("change", () => {
      const waveform = normalizeWaveform(waveformSelect.value);
      updateSettings({ waveform }, `Waveform set to ${waveform}`);
    });

    shell.querySelector<HTMLSelectElement>("select[data-perform-setting='chord-playback-style']")?.addEventListener("change", (event) => {
      const chordPlaybackStyle = (event.currentTarget as HTMLSelectElement).value === "arpeggio" ? "arpeggio" : "block";
      updateSettings(
        { chordPlaybackStyle },
        chordPlaybackStyle === "arpeggio" ? "Chord playback set to ascending arpeggio" : "Chord playback set to block chords",
      );
    });

    shell.querySelectorAll<HTMLInputElement>("input[data-effect-enabled]").forEach((input) => {
      input.addEventListener("change", () => {
        const key = input.dataset.effectEnabled;
        if (key !== "chorusEnabled" && key !== "delayEnabled") return;
        const status = shell.querySelector<HTMLElement>(`[data-effect-status='${key}']`);
        if (status) status.textContent = `· ${input.checked ? "On" : "Off"}`;
        updateSettings({ effectRack: { ...getSettings().effectRack, [key]: input.checked } }, `${key === "chorusEnabled" ? "Chorus" : "Delay"} ${input.checked ? "on" : "off"}`);
      });
    });

    shell.querySelectorAll<HTMLInputElement>("input[data-effect-param]").forEach((input) => {
      input.addEventListener("input", () => {
        const key = input.dataset.effectParam;
        const limits: Partial<Record<keyof EffectRack, [number, number]>> = {
          chorusDepth: [0, 30], delayTime: [20, 1000], delayFeedback: [0, 80], delayMix: [0, 100],
        };
        if (!key || !(key in limits)) return;
        const typedKey = key as keyof EffectRack;
        const bounds = limits[typedKey];
        const number = Number(input.value);
        if (!bounds || !Number.isFinite(number)) return;
        const value = clamp(number, ...bounds);
        const label = shell.querySelector<HTMLElement>(`[data-effect-value='${key}']`);
        if (label) label.textContent = String(value);
        updateSettings({ effectRack: { ...getSettings().effectRack, [key]: value } });
      });
    });

    const bassPresetSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='bass-preset']");
    bassPresetSelect?.addEventListener("change", () => {
      const bassPreset = normalizeBassPreset(bassPresetSelect.value);
      updateSettings({ bassPreset }, `Bass set to ${BASS_PRESET_LABELS[bassPreset]}`);
    });
  }

  return { bindAppMenuPanel, bindSettingsPanel, bindPerformPanel };
}
