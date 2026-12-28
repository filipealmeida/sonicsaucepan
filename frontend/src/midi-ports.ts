import type { MidiPortOption } from "./app-state";

export type MidiOutputLike = {
  id: string;
  name?: string | null;
  send: (data: number[], timestamp?: number) => void;
};

export type MidiAccessLike = {
  outputs?: {
    get?: (id: string) => MidiOutputLike | undefined;
    forEach?: (callback: (value: MidiOutputLike) => void) => void;
    values?: () => IterableIterator<MidiOutputLike>;
  };
  onstatechange: MIDIAccess["onstatechange"];
};

export function normalizeMidiPortName(name: string | null | undefined, fallbackId: string): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  return trimmed.length > 0 ? trimmed : `MIDI ${fallbackId}`;
}

export function collectWebMidiPorts(access: MidiAccessLike): MidiPortOption[] {
  const ports: MidiPortOption[] = [];
  const outputs = access.outputs;
  if (outputs?.forEach) {
    outputs.forEach((output) => {
      ports.push({ id: output.id, name: normalizeMidiPortName(output.name, output.id) });
    });
    return ports;
  }
  if (outputs?.values) {
    for (const output of outputs.values()) {
      ports.push({ id: output.id, name: normalizeMidiPortName(output.name, output.id) });
    }
  }
  return ports;
}

export function resolveMidiOutput(access: MidiAccessLike | null, portId: string): MidiOutputLike | null {
  const outputs = access?.outputs;
  if (!outputs) {
    return null;
  }
  if (outputs.get) {
    return outputs.get(portId) ?? null;
  }
  // forEach fallback for environments without .get()
  let found: MidiOutputLike | null = null;
  outputs.forEach?.((output) => {
    if (output.id === portId) {
      found = output;
    }
  });
  if (found) {
    return found;
  }
  if (outputs.values) {
    for (const output of outputs.values()) {
      if (output.id === portId) {
        return output;
      }
    }
  }
  return null;
}
