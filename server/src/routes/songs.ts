import type { FastifyInstance } from 'fastify';
import type { GuitarDb } from '../db.js';
import type { Lesson, NoteStep } from '../../../shared/types.js';
import { parseGuitarProBytes } from '../gpImporter.js';
import {
  exportStepsToMidiBuffer,
  stringShiftFromSettings,
  parseMidiBytes,
  parseTextNotesToTab,
} from '../midiConverter.js';

const MAX_STEPS = 2000;

function sanitizeSteps(raw: unknown[]): NoteStep[] | null {
  if (raw.length > MAX_STEPS) return null;
  const steps: NoteStep[] = [];
  for (const item of raw) {
    const s = (item ?? {}) as Partial<NoteStep>;
    if (!Number.isInteger(s.string) || s.string! < 1 || s.string! > 6) return null;
    if (!Number.isInteger(s.fret) || s.fret! < 0 || s.fret! > 24) return null;
    const finger = Number.isInteger(s.finger) && s.finger! >= 0 && s.finger! <= 4 ? s.finger! : 0;
    const beats = Number(s.beats);
    steps.push({
      string: s.string!,
      fret: s.fret!,
      finger,
      ...(beats > 0 && beats <= 16 ? { beats } : {}),
      ...(typeof s.label === 'string' && s.label ? { label: s.label.slice(0, 120) } : {}),
    });
  }
  return steps;
}

export async function registerSongRoutes(
  app: FastifyInstance,
  db: GuitarDb
): Promise<void> {
  app.get('/api/songs', async () => {
    return db.listCustomSongs();
  });

  app.post<{ Body: Omit<Lesson, 'id' | 'isCustom' | 'createdAt'> }>(
    '/api/songs',
    async (req, reply) => {
      const body = req.body;
      if (!body || !body.title?.trim() || !Array.isArray(body.steps) || body.steps.length === 0) {
        return reply
          .code(400)
          .send({ error: 'title and at least one step are required' });
      }
      const steps = sanitizeSteps(body.steps);
      if (!steps) {
        return reply.code(400).send({
          error: 'Некорректные ноты: струна должна быть от 1 до 6, лад от 0 до 24.',
        });
      }
      const created = db.createCustomSong({ ...body, steps });
      return reply.code(201).send(created);
    }
  );

  // Import Guitar Pro (.gp3, .gp4, .gp5, .gpx, .gp, .xml, .tex)
  app.post('/api/songs/import-gp', async (req, reply) => {
    const filePart = await req.file();
    if (!filePart) {
      return reply.code(400).send({ error: 'Guitar Pro file is required' });
    }

    const buffer = await filePart.toBuffer();
    try {
      const parsed = parseGuitarProBytes(new Uint8Array(buffer), filePart.filename);
      if (parsed.tracks.length === 0) {
        return reply
          .code(422)
          .send({ error: 'В файле не найдено гитарных дорожек с нотами.' });
      }
      return parsed;
    } catch (err) {
      return reply.code(422).send({
        error:
          err instanceof Error
            ? `Не удалось разобрать файл Guitar Pro: ${err.message}`
            : 'Не удалось разобрать файл Guitar Pro.',
      });
    }
  });

  // Import Standard MIDI (.mid, .midi) -> optimal guitar tablature tracks
  app.post('/api/songs/import-midi', async (req, reply) => {
    const filePart = await req.file();
    if (!filePart) {
      return reply.code(400).send({ error: 'MIDI-файл (.mid) обязателен' });
    }
    const semitoneOffset = stringShiftFromSettings(db.getSettings());
    const buffer = await filePart.toBuffer();
    try {
      const parsed = parseMidiBytes(
        new Uint8Array(buffer),
        filePart.filename,
        semitoneOffset
      );
      if (parsed.tracks.length === 0) {
        return reply
          .code(422)
          .send({ error: 'В MIDI-файле не найдено мелодических дорожек с нотами.' });
      }
      return parsed;
    } catch (err) {
      return reply.code(422).send({
        error:
          err instanceof Error
            ? `Не удалось разобрать MIDI: ${err.message}`
            : 'Не удалось разобрать MIDI-файл.',
      });
    }
  });

  // Convert plain-text notes (Russian "Ми Фа# Соль" or Latin "E4 F#4 G4") -> guitar tablature
  app.post<{ Body: { text?: string; semitoneOffset?: number } }>(
    '/api/songs/convert-notes',
    async (req, reply) => {
      const text = (req.body?.text ?? '').trim();
      if (!text) {
        return reply.code(400).send({ error: 'Введите хотя бы одну ноту.' });
      }
      const offset =
        typeof req.body?.semitoneOffset === 'number'
          ? req.body.semitoneOffset
          : stringShiftFromSettings(db.getSettings());
      const result = parseTextNotesToTab(text, offset);
      if (result.steps.length === 0) {
        return reply.code(422).send({
          error:
            'Не удалось распознать ноты. Пример: «Ми Фа# Соль Ля Си» или «E4 F#4 G4 A4 B4».',
        });
      }
      return result;
    }
  );

  // Export any NoteStep[] song to a downloadable Standard MIDI (.mid) file
  app.post<{ Body: { title?: string; bpm?: number; steps?: NoteStep[] } }>(
    '/api/songs/export-midi',
    async (req, reply) => {
      const steps = req.body?.steps;
      if (!Array.isArray(steps) || steps.length === 0) {
        return reply.code(400).send({ error: 'steps[] is required for MIDI export' });
      }
      const semitoneOffset = stringShiftFromSettings(db.getSettings());
      const midiBuf = exportStepsToMidiBuffer(steps, {
        title: req.body?.title || 'GuitarLearn',
        bpm: req.body?.bpm || 90,
        semitoneOffset,
      });
      const safeName = (req.body?.title || 'guitarlearn-song')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 48) || 'guitarlearn';
      reply.header('Content-Type', 'audio/midi');
      reply.header('Content-Disposition', `attachment; filename="${safeName}.mid"`);
      return reply.send(midiBuf);
    }
  );

  app.delete<{ Params: { id: string } }>('/api/songs/:id', async (req, reply) => {
    const ok = db.deleteCustomSong(req.params.id);
    if (!ok) {
      return reply.code(404).send({ error: 'Song not found' });
    }
    return { ok: true };
  });
}
