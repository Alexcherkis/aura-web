import { EdgeTTS } from 'node-edge-tts';
import fs from 'fs';
import path from 'path';
import os from 'os';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { text } = req.body;
  if (!text) {
    return res.status(400).json({ error: 'Text is required' });
  }

  try {
    // Настраиваем TTS: голос Светланы, слегка ускоренный, для естественности
    const tts = new EdgeTTS({
      voice: 'ru-RU-SvetlanaNeural',
      lang: 'ru-RU',
      outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
      rate: '+10%',
      pitch: '+5Hz'
    });

    const tmpPath = path.join(os.tmpdir(), `tts-${Date.now()}-${Math.random().toString(36).substr(2, 9)}.mp3`);
    
    // Генерируем аудио во временный файл
    await tts.ttsPromise(text, tmpPath);

    // Читаем сгенерированный файл и отправляем его на фронт
    const stat = fs.statSync(tmpPath);
    res.writeHead(200, {
      'Content-Type': 'audio/mpeg',
      'Content-Length': stat.size,
    });

    const readStream = fs.createReadStream(tmpPath);
    readStream.pipe(res);
    
    // Удаляем файл после отправки
    readStream.on('end', () => {
      fs.unlinkSync(tmpPath);
    });

  } catch (error) {
    console.error('TTS Error:', error);
    res.status(500).json({ error: 'Failed to generate speech' });
  }
}
