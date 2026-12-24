import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { GuitarDb } from '../db.js';

const execFileAsync = promisify(execFile);

async function transcodeToM4a(inputPath: string, outputPath: string): Promise<boolean> {
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inputPath,
        '-vn',
        '-ac',
        '1',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        outputPath,
      ],
      { timeout: 30_000 }
    );
    return fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
  } catch {
    return false;
  }
}

export async function registerRecordingRoutes(
  app: FastifyInstance,
  db: GuitarDb,
  config: AppConfig
): Promise<void> {
  app.get('/api/recordings', async () => {
    return db.listRecordings(50);
  });

  app.post('/api/recordings', async (req, reply) => {
    const parts = req.parts();
    const fields: Record<string, string> = {};
    let uploadedTempPath: string | null = null;
    let uploadedMime = 'audio/webm';
    let truncated = false;
    const id = crypto.randomUUID();

    for await (const part of parts) {
      if (part.type === 'file') {
        uploadedMime = part.mimetype || 'audio/webm';
        const ext = uploadedMime.includes('mp4')
          ? '.m4a'
          : uploadedMime.includes('wav')
            ? '.wav'
            : uploadedMime.includes('ogg')
              ? '.ogg'
              : '.webm';
        uploadedTempPath = path.join(config.recordingsDir, `${id}.raw${ext}`);
        const ws = fs.createWriteStream(uploadedTempPath);
        await new Promise<void>((resolve, reject) => {
          part.file.pipe(ws);
          part.file.on('error', reject);
          ws.on('finish', resolve);
          ws.on('error', reject);
        });
        truncated ||= part.file.truncated;
      } else {
        fields[part.fieldname] = String(part.value ?? '');
      }
    }

    if (!uploadedTempPath || !fs.existsSync(uploadedTempPath)) {
      return reply.code(400).send({ error: 'Audio file is required' });
    }

    if (truncated) {
      fs.rmSync(uploadedTempPath, { force: true });
      return reply.code(413).send({ error: 'Запись слишком большая (больше 30 МБ) и не сохранена.' });
    }

    let finalFilename = `${id}.m4a`;
    let finalMime = 'audio/mp4';
    const targetM4aPath = path.join(config.recordingsDir, finalFilename);

    // Transcode to cross-platform AAC .m4a (works on iOS Safari, Android Chrome, Desktop)
    const transcoded = await transcodeToM4a(uploadedTempPath, targetM4aPath);
    if (transcoded) {
      fs.rmSync(uploadedTempPath, { force: true });
    } else {
      // Fallback: keep original uploaded audio format
      const fallbackExt = path.extname(uploadedTempPath) || '.webm';
      finalFilename = `${id}${fallbackExt}`;
      finalMime = uploadedMime;
      fs.renameSync(uploadedTempPath, path.join(config.recordingsDir, finalFilename));
    }

    const finalPath = path.join(config.recordingsDir, finalFilename);
    const stat = fs.statSync(finalPath);

    const created = db.createRecording({
      id,
      lessonId: fields.lessonId || 'freeplay',
      lessonTitle: fields.lessonTitle || 'Свободная игра',
      filename: finalFilename,
      mimeType: finalMime,
      durationSec: Math.max(0, Number(fields.durationSec) || 0),
      sizeBytes: stat.size,
      bpm: Math.round(Number(fields.bpm) || 72),
      accuracy: fields.accuracy ? Number(fields.accuracy) : null,
      avgClarity: fields.avgClarity ? Number(fields.avgClarity) : null,
      notes: (fields.notes || '').slice(0, 500),
      createdAt: new Date().toISOString(),
    });

    return reply.code(201).send(created);
  });

  app.get<{ Params: { id: string } }>('/api/recordings/:id/audio', async (req, reply) => {
    const rec = db.getRecordingById(req.params.id);
    if (!rec) {
      return reply.code(404).send({ error: 'Recording not found' });
    }

    const filePath = path.join(config.recordingsDir, rec.filename);
    if (!fs.existsSync(filePath)) {
      return reply.code(404).send({ error: 'Recording file missing on disk' });
    }

    const fileSize = fs.statSync(filePath).size;
    const range = req.headers.range;

    reply.header('Accept-Ranges', 'bytes');
    reply.header('Content-Type', rec.mimeType);

    if (range) {
      const match = /bytes=(\d+)-(\d*)/.exec(range);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
        if (start >= fileSize || start > end) {
          return reply.code(416).header('Content-Range', `bytes */${fileSize}`).send();
        }
        reply.code(206);
        reply.header('Content-Range', `bytes ${start}-${end}/${fileSize}`);
        reply.header('Content-Length', end - start + 1);
        return reply.send(fs.createReadStream(filePath, { start, end }));
      }
    }

    reply.header('Content-Length', fileSize);
    return reply.send(fs.createReadStream(filePath));
  });

  app.delete<{ Params: { id: string } }>('/api/recordings/:id', async (req, reply) => {
    const deleted = db.deleteRecording(req.params.id);
    if (!deleted) {
      return reply.code(404).send({ error: 'Recording not found' });
    }
    const filePath = path.join(config.recordingsDir, deleted.filename);
    fs.rmSync(filePath, { force: true });
    return { ok: true };
  });
}
