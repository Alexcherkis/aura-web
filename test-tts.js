import { EdgeTTS } from 'node-edge-tts';
import fs from 'fs';
const tts = new EdgeTTS({ voice: 'ru-RU-SvetlanaNeural' });
tts.ttsPromise('Привет', 'test.mp3').then(() => {
  console.log("Size: ", fs.statSync('test.mp3').size);
}).catch(console.error);
