export type AmbientSound = "rain" | "wind";

export function createAmbientAudio() {
  const context = new AudioContext();
  const source = context.createBufferSource();
  const buffer = context.createBuffer(
    1,
    context.sampleRate * 3,
    context.sampleRate,
  );
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++)
    samples[index] = Math.random() * 2 - 1;
  source.buffer = buffer;
  source.loop = true;
  const filter = context.createBiquadFilter();
  const volume = context.createGain();
  volume.gain.value = 0;
  source.connect(filter).connect(volume).connect(context.destination);
  source.start();
  return {
    resume: () => context.resume(),
    setSound(sound: AmbientSound) {
      filter.type = sound === "rain" ? "bandpass" : "lowpass";
      filter.frequency.value = sound === "rain" ? 1450 : 340;
      filter.Q.value = sound === "rain" ? 0.6 : 0.75;
    },
    setVolume(level: number) {
      volume.gain.setTargetAtTime(level * 0.4, context.currentTime, 0.08);
    },
    close() {
      source.disconnect();
      source.stop();
      void context.close().catch(() => {});
    },
  };
}
