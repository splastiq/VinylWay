export function isAudioFile(file: Pick<File, 'type' | 'name'>): boolean {
  return file.type.startsWith('audio/') || /\.(mp3|wav|wave|aif|aiff|flac|ogg|opus|m4a|aac|mp4|webm|weba)$/i.test(file.name);
}
