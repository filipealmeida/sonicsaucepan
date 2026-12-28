use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum Waveform {
    Sine,
    Square,
    Saw,
    Triangle,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FilterConfig {
    pub enabled: bool,
    pub cutoff_hz: f32,
    pub resonance: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum EffectConfig {
    Compression {
        threshold_db: f32,
        ratio: f32,
        makeup_gain_db: f32,
    },
    Distortion {
        drive: f32,
        mix: f32,
    },
    Phase {
        rate_hz: f32,
        depth: f32,
        mix: f32,
        feedback: f32,
    },
    Chorus {
        rate_hz: f32,
        depth_ms: f32,
        mix: f32,
    },
    Delay {
        mix: f32,
        feedback: f32,
        time_ms: f32,
    },
    Reverb {
        mix: f32,
        room_size: f32,
    },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum EffectPreset {
    Clean,
    WarmPad,
    AmbientWash,
    LofiDrive,
    ClubPunch,
    SpaceEcho,
    DreamChorus,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SynthConfig {
    pub sample_rate: u32,
    pub bpm: f32,
    pub beats_per_chord: f32,
    pub master_gain: f32,
    pub attack_s: f32,
    pub release_s: f32,
    pub waveform: Waveform,
    pub filter: Option<FilterConfig>,
    pub effects: Vec<EffectConfig>,
}

impl Default for SynthConfig {
    fn default() -> Self {
        Self {
            sample_rate: 44_100,
            bpm: 120.0,
            beats_per_chord: 4.0,
            master_gain: 0.2,
            attack_s: 0.01,
            release_s: 0.08,
            waveform: Waveform::Sine,
            filter: None,
            effects: Vec::new(),
        }
    }
}

impl EffectPreset {
    pub fn name(self) -> &'static str {
        match self {
            Self::Clean => "clean",
            Self::WarmPad => "warm_pad",
            Self::AmbientWash => "ambient_wash",
            Self::LofiDrive => "lofi_drive",
            Self::ClubPunch => "club_punch",
            Self::SpaceEcho => "space_echo",
            Self::DreamChorus => "dream_chorus",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            Self::Clean => "Minimal processing for a transparent baseline",
            Self::WarmPad => "Soft pad texture with compression, chorus, and reverb",
            Self::AmbientWash => "Wide, slow, spacious atmosphere with delay and reverb",
            Self::LofiDrive => "Gritty, filtered, slightly saturated lo-fi tone",
            Self::ClubPunch => "Tighter, compressed, punchier club-style sound",
            Self::SpaceEcho => "Echo-forward, roomy, and spacious with phase movement",
            Self::DreamChorus => "Dreamy shimmering chorus with supportive reverb",
        }
    }

    pub fn apply_to_config(self, config: &mut SynthConfig) {
        config.effects = self.effects();
        match self {
            Self::Clean => {
                config.waveform = Waveform::Sine;
                config.filter = None;
                config.master_gain = 0.2;
            }
            Self::WarmPad => {
                config.waveform = Waveform::Triangle;
                config.filter = Some(FilterConfig {
                    enabled: true,
                    cutoff_hz: 3_200.0,
                    resonance: 0.0,
                });
                config.master_gain = 0.18;
            }
            Self::AmbientWash => {
                config.waveform = Waveform::Sine;
                config.filter = Some(FilterConfig {
                    enabled: true,
                    cutoff_hz: 4_800.0,
                    resonance: 0.0,
                });
                config.master_gain = 0.16;
            }
            Self::LofiDrive => {
                config.waveform = Waveform::Saw;
                config.filter = Some(FilterConfig {
                    enabled: true,
                    cutoff_hz: 1_800.0,
                    resonance: 0.0,
                });
                config.master_gain = 0.22;
            }
            Self::ClubPunch => {
                config.waveform = Waveform::Square;
                config.filter = Some(FilterConfig {
                    enabled: true,
                    cutoff_hz: 2_800.0,
                    resonance: 0.0,
                });
                config.master_gain = 0.25;
            }
            Self::SpaceEcho => {
                config.waveform = Waveform::Sine;
                config.filter = None;
                config.master_gain = 0.18;
            }
            Self::DreamChorus => {
                config.waveform = Waveform::Triangle;
                config.filter = Some(FilterConfig {
                    enabled: true,
                    cutoff_hz: 5_500.0,
                    resonance: 0.0,
                });
                config.master_gain = 0.17;
            }
        }
    }

    pub fn effects(self) -> Vec<EffectConfig> {
        match self {
            Self::Clean => vec![],
            Self::WarmPad => vec![
                EffectConfig::Compression {
                    threshold_db: -20.0,
                    ratio: 2.5,
                    makeup_gain_db: 2.5,
                },
                EffectConfig::Chorus {
                    rate_hz: 0.25,
                    depth_ms: 10.0,
                    mix: 0.28,
                },
                EffectConfig::Reverb {
                    mix: 0.22,
                    room_size: 0.62,
                },
            ],
            Self::AmbientWash => vec![
                EffectConfig::Compression {
                    threshold_db: -24.0,
                    ratio: 2.0,
                    makeup_gain_db: 1.0,
                },
                EffectConfig::Phase {
                    rate_hz: 0.28,
                    depth: 0.9,
                    mix: 0.22,
                    feedback: 0.08,
                },
                EffectConfig::Chorus {
                    rate_hz: 0.55,
                    depth_ms: 14.0,
                    mix: 0.30,
                },
                EffectConfig::Delay {
                    mix: 0.24,
                    feedback: 0.35,
                    time_ms: 360.0,
                },
                EffectConfig::Reverb {
                    mix: 0.34,
                    room_size: 0.88,
                },
            ],
            Self::LofiDrive => vec![
                EffectConfig::Compression {
                    threshold_db: -14.0,
                    ratio: 4.0,
                    makeup_gain_db: 1.5,
                },
                EffectConfig::Distortion {
                    drive: 1.5,
                    mix: 0.38,
                },
                EffectConfig::Delay {
                    mix: 0.16,
                    feedback: 0.22,
                    time_ms: 220.0,
                },
            ],
            Self::ClubPunch => vec![
                EffectConfig::Compression {
                    threshold_db: -10.0,
                    ratio: 5.5,
                    makeup_gain_db: 4.0,
                },
                EffectConfig::Distortion {
                    drive: 0.8,
                    mix: 0.18,
                },
                EffectConfig::Delay {
                    mix: 0.10,
                    feedback: 0.18,
                    time_ms: 140.0,
                },
            ],
            Self::SpaceEcho => vec![
                EffectConfig::Phase {
                    rate_hz: 0.18,
                    depth: 0.7,
                    mix: 0.16,
                    feedback: 0.05,
                },
                EffectConfig::Delay {
                    mix: 0.30,
                    feedback: 0.42,
                    time_ms: 480.0,
                },
                EffectConfig::Reverb {
                    mix: 0.28,
                    room_size: 0.95,
                },
            ],
            Self::DreamChorus => vec![
                EffectConfig::Compression {
                    threshold_db: -22.0,
                    ratio: 2.2,
                    makeup_gain_db: 1.2,
                },
                EffectConfig::Chorus {
                    rate_hz: 0.8,
                    depth_ms: 11.0,
                    mix: 0.36,
                },
                EffectConfig::Reverb {
                    mix: 0.24,
                    room_size: 0.80,
                },
            ],
        }
    }
}

pub fn preset_names() -> Vec<&'static str> {
    vec![
        EffectPreset::Clean.name(),
        EffectPreset::WarmPad.name(),
        EffectPreset::AmbientWash.name(),
        EffectPreset::LofiDrive.name(),
        EffectPreset::ClubPunch.name(),
        EffectPreset::SpaceEcho.name(),
        EffectPreset::DreamChorus.name(),
    ]
}

pub fn preset_catalog() -> Vec<(EffectPreset, &'static str, &'static str)> {
    vec![
        (
            EffectPreset::Clean,
            EffectPreset::Clean.name(),
            EffectPreset::Clean.description(),
        ),
        (
            EffectPreset::WarmPad,
            EffectPreset::WarmPad.name(),
            EffectPreset::WarmPad.description(),
        ),
        (
            EffectPreset::AmbientWash,
            EffectPreset::AmbientWash.name(),
            EffectPreset::AmbientWash.description(),
        ),
        (
            EffectPreset::LofiDrive,
            EffectPreset::LofiDrive.name(),
            EffectPreset::LofiDrive.description(),
        ),
        (
            EffectPreset::ClubPunch,
            EffectPreset::ClubPunch.name(),
            EffectPreset::ClubPunch.description(),
        ),
        (
            EffectPreset::SpaceEcho,
            EffectPreset::SpaceEcho.name(),
            EffectPreset::SpaceEcho.description(),
        ),
        (
            EffectPreset::DreamChorus,
            EffectPreset::DreamChorus.name(),
            EffectPreset::DreamChorus.description(),
        ),
    ]
}

pub fn effect_preset_by_name(name: &str) -> Option<EffectPreset> {
    match name.trim().to_ascii_lowercase().as_str() {
        "clean" => Some(EffectPreset::Clean),
        "warm_pad" | "warmpad" | "warm-pad" => Some(EffectPreset::WarmPad),
        "ambient_wash" | "ambientwash" | "ambient-wash" => Some(EffectPreset::AmbientWash),
        "lofi_drive" | "lofidrive" | "lofi-drive" | "lofi" => Some(EffectPreset::LofiDrive),
        "club_punch" | "clubpunch" | "club-punch" | "punch" => Some(EffectPreset::ClubPunch),
        "space_echo" | "spaceecho" | "space-echo" => Some(EffectPreset::SpaceEcho),
        "dream_chorus" | "dreamchorus" | "dream-chorus" => Some(EffectPreset::DreamChorus),
        _ => None,
    }
}
