use crate::{Result, SsAudioError};

pub fn write_wav_mono_i16(path: &std::path::Path, sample_rate: u32, samples: &[f32]) -> Result<()> {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };

    let mut writer =
        hound::WavWriter::create(path, spec).map_err(|e| SsAudioError::WavOutput(e.to_string()))?;

    for sample in samples {
        let v = (sample.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
        writer
            .write_sample(v)
            .map_err(|e| SsAudioError::WavOutput(e.to_string()))?;
    }

    writer
        .finalize()
        .map_err(|e| SsAudioError::WavOutput(e.to_string()))?;
    Ok(())
}
