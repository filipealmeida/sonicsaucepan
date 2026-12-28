use serde::{Deserialize, Serialize};

use crate::{Result, SsAudioError};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlayableChord {
    pub name: String,
    pub midi_notes: Vec<u8>,
}

pub fn chord_symbol_to_playable(symbol: &str, octave: i8) -> Result<PlayableChord> {
    let trimmed = symbol.trim();
    if trimmed.is_empty() {
        return Err(SsAudioError::InvalidChordSymbol(symbol.to_string()));
    }

    let (root_str, quality) = split_root_and_quality(trimmed)?;
    let root_semitone = root_to_semitone(root_str)?;
    let intervals = quality_to_intervals(quality)?;

    let base = ((octave as i16 + 1) * 12) + i16::from(root_semitone);
    if !(0..=127).contains(&base) {
        return Err(SsAudioError::MidiOutOfRange(base));
    }

    let mut midi_notes = Vec::with_capacity(intervals.len());
    for interval in intervals {
        let note = base + i16::from(*interval);
        if !(0..=127).contains(&note) {
            return Err(SsAudioError::MidiOutOfRange(note));
        }
        midi_notes.push(note as u8);
    }

    Ok(PlayableChord {
        name: trimmed.to_string(),
        midi_notes,
    })
}

fn split_root_and_quality(symbol: &str) -> Result<(&str, &str)> {
    let bytes = symbol.as_bytes();
    if bytes.is_empty() {
        return Err(SsAudioError::InvalidChordSymbol(symbol.to_string()));
    }

    let c0 = bytes[0] as char;
    if !matches!(c0, 'A'..='G' | 'a'..='g') {
        return Err(SsAudioError::InvalidChordSymbol(symbol.to_string()));
    }

    let mut root_end = 1usize;
    if bytes.len() > 1 {
        let c1 = bytes[1] as char;
        if c1 == '#' || c1 == 'b' || c1 == 'B' {
            root_end = 2;
        }
    }

    Ok((&symbol[..root_end], &symbol[root_end..]))
}

fn root_to_semitone(root: &str) -> Result<u8> {
    let r = root.to_ascii_uppercase();
    let semitone = match r.as_str() {
        "C" => 0,
        "C#" | "DB" => 1,
        "D" => 2,
        "D#" | "EB" => 3,
        "E" | "FB" => 4,
        "F" | "E#" => 5,
        "F#" | "GB" => 6,
        "G" => 7,
        "G#" | "AB" => 8,
        "A" => 9,
        "A#" | "BB" => 10,
        "B" | "CB" => 11,
        _ => return Err(SsAudioError::InvalidChordSymbol(root.to_string())),
    };
    Ok(semitone)
}

fn quality_to_intervals(quality: &str) -> Result<&'static [u8]> {
    let q = quality.trim().to_ascii_lowercase();
    let intervals: &'static [u8] = match q.as_str() {
        "" | "maj" => &[0, 4, 7],
        "m" | "min" => &[0, 3, 7],
        "5" => &[0, 7],
        "7" => &[0, 4, 7, 10],
        "maj7" => &[0, 4, 7, 11],
        "m7" | "min7" => &[0, 3, 7, 10],
        "dim" => &[0, 3, 6],
        "dim7" => &[0, 3, 6, 9],
        "aug" => &[0, 4, 8],
        "sus2" => &[0, 2, 7],
        "sus4" => &[0, 5, 7],
        "add9" => &[0, 4, 7, 14],
        _ => return Err(SsAudioError::InvalidChordSymbol(quality.to_string())),
    };
    Ok(intervals)
}
