export function wav(left, right) {
  if (!left.length || left.length !== right.length)
    throw new Error("Invalid channels");
  const bytes = new ArrayBuffer(44 + left.length * 4);
  const view = new DataView(bytes);
  const label = (at, text) =>
    new Uint8Array(bytes, at, text.length).set(new TextEncoder().encode(text));
  label(0, "RIFF");
  view.setUint32(4, bytes.byteLength - 8, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 176400, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, bytes.byteLength - 44, true);
  let peak = 1;
  for (let i = 0; i < left.length; i++)
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  if (!Number.isFinite(peak)) throw new Error("Invalid samples");
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + i * 4, Math.round((left[i] * 32767) / peak), true);
    view.setInt16(46 + i * 4, Math.round((right[i] * 32767) / peak), true);
  }
  return new Blob([bytes], { type: "audio/wav" });
}
