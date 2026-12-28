use std::time::Duration;

use midir::{MidiOutput, MidiOutputConnection};

use crate::{Result, SsAudioError, chord::PlayableChord};

pub fn available_midi_output_ports() -> Result<Vec<String>> {
    let midi_out =
        MidiOutput::new("sonic-saucepan").map_err(|e| SsAudioError::MidiOutput(e.to_string()))?;
    let ports = midi_out.ports();
    let mut names = Vec::with_capacity(ports.len());

    for port in ports {
        let name = midi_out
            .port_name(&port)
            .map_err(|e| SsAudioError::MidiOutput(e.to_string()))?;
        names.push(name);
    }

    Ok(names)
}

#[cfg(not(target_arch = "wasm32"))]
pub fn send_progression_midi_blocking(
    chords: &[PlayableChord],
    bpm: f32,
    beats_per_chord: f32,
    channel: u8,
    output_port_index: usize,
) -> Result<()> {
    if chords.is_empty() {
        return Err(SsAudioError::InvalidConfig(
            "progression must have at least one chord".to_string(),
        ));
    }
    if bpm <= 0.0 || beats_per_chord <= 0.0 {
        return Err(SsAudioError::InvalidConfig(
            "bpm and beats_per_chord must be > 0".to_string(),
        ));
    }

    let status_channel = validate_midi_channel(channel)?;
    let mut conn = connect_midi_output(output_port_index)?;
    let chord_duration = Duration::from_secs_f32((60.0 / bpm) * beats_per_chord);

    for chord in chords {
        note_on_all(&mut conn, status_channel, &chord.midi_notes)?;
        std::thread::sleep(chord_duration);
        note_off_all(&mut conn, status_channel, &chord.midi_notes)?;
    }

    // All Notes Off (CC123) as a guard against hanging notes.
    conn.send(&[0xB0 | status_channel, 123, 0])
        .map_err(|e| SsAudioError::MidiOutput(e.to_string()))?;

    Ok(())
}

#[cfg(not(target_arch = "wasm32"))]

pub(crate) fn validate_midi_channel(channel_1_to_16: u8) -> Result<u8> {
    if !(1..=16).contains(&channel_1_to_16) {
        return Err(SsAudioError::InvalidConfig(
            "midi channel must be in 1..=16".to_string(),
        ));
    }
    Ok(channel_1_to_16 - 1)
}

#[cfg(not(target_arch = "wasm32"))]
fn connect_midi_output(output_port_index: usize) -> Result<MidiOutputConnection> {
    let midi_out =
        MidiOutput::new("sonic-saucepan").map_err(|e| SsAudioError::MidiOutput(e.to_string()))?;
    let ports = midi_out.ports();
    let Some(port) = ports.get(output_port_index) else {
        return Err(SsAudioError::MidiOutput(format!(
            "invalid output port index {output_port_index}; available ports: {}",
            ports.len()
        )));
    };

    midi_out
        .connect(port, "ss_cli-midi-out")
        .map_err(|e| SsAudioError::MidiOutput(e.to_string()))
}

#[cfg(not(target_arch = "wasm32"))]
fn note_on_all(conn: &mut MidiOutputConnection, channel: u8, notes: &[u8]) -> Result<()> {
    for note in notes {
        conn.send(&[0x90 | channel, *note, 100])
            .map_err(|e| SsAudioError::MidiOutput(e.to_string()))?;
    }
    Ok(())
}

#[cfg(not(target_arch = "wasm32"))]
fn note_off_all(conn: &mut MidiOutputConnection, channel: u8, notes: &[u8]) -> Result<()> {
    for note in notes {
        conn.send(&[0x80 | channel, *note, 0])
            .map_err(|e| SsAudioError::MidiOutput(e.to_string()))?;
    }
    Ok(())
}
