export type GuitarType = 'acoustic' | 'classical' | 'guitalele' | 'electric';
export type TuningPresetId = 'standard' | 'drop_d' | 'eb_standard' | 'open_g';

export type StringNumber = 1 | 2 | 3 | 4 | 5 | 6;

/** Поправка каждой струны в полутонах относительно E2–A2–D3–G3–B3–E4 */
export const TUNING_STRING_OFFSETS: Record<TuningPresetId, Record<StringNumber, number>> = {
  standard: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
  drop_d: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: -2 },
  eb_standard: { 1: -1, 2: -1, 3: -1, 4: -1, 5: -1, 6: -1 },
  open_g: { 1: -2, 2: 0, 3: 0, 4: 0, 5: -2, 6: -2 },
};
export type InputChannelMode = 'mix' | 'left' | 'right';
export type AmpTone = 'clean' | 'crunch';
export type RightHandAction = 'p' | 'i' | 'm' | 'a' | 'down' | 'up';
export type LessonCategory = 'basics' | 'warmup' | 'speed' | 'melody' | 'scale' | 'chords' | 'custom';
export type DifficultyLevel = 'beginner' | 'easy' | 'intermediate';

export interface UserSettings {
  guitarType: GuitarType;
  leftHanded: boolean;
  noiseGate: number;          // 0.004 - 0.15 RMS threshold
  toleranceCents: number;     // 15 - 50 cents allowed deviation
  minClarity: number;         // 0.70 - 0.96 minimum clarity to accept note
  holdDurationMs: number;     // 60 - 250 ms hold duration in wait mode
  inputChannel: InputChannelMode;
  inputGain: number;          // 0.5 - 4.0 software preamp gain
  monitorEnabled: boolean;    // headphone monitoring (electric guitar only)
  ampTone: AmpTone;           // clean or warm crunch monitor tone
  monitorVolume: number;      // 0 - 1 headphone amp volume
  defaultBpm: number;         // 40 - 160
  metronomeVolume: number;    // 0 - 1
  referenceVolume: number;    // 0 - 1
  showNoteNames: boolean;
  /** Overlay every fret's note name across the entire fretboard for visual memorization */
  showFretboardNotes: boolean;
  /** Show classical treble-clef staff notation above tablature */
  showStaffNotation: boolean;
  /** Daily practice goal in minutes (e.g. 10, 15, 20, 30) */
  dailyGoalMinutes: number;
  /** Daily reminder time in HH:MM format (empty = off) */
  reminderTime: string;
  /** Virtual / physical capo fret (0 = no capo, 1..7) */
  capoFret: number;
  /** Alternative guitar tuning preset */
  tuningPreset: TuningPresetId;
}

export const DEFAULT_SETTINGS: UserSettings = {
  guitarType: 'classical',
  leftHanded: false,
  noiseGate: 0.01,
  toleranceCents: 38,
  minClarity: 0.78,
  holdDurationMs: 110,
  inputChannel: 'mix',
  inputGain: 1.35,
  monitorEnabled: false,
  ampTone: 'clean',
  monitorVolume: 0.5,
  defaultBpm: 72,
  metronomeVolume: 0.5,
  referenceVolume: 0.65,
  showNoteNames: true,
  showFretboardNotes: false,
  showStaffNotation: true,
  dailyGoalMinutes: 15,
  reminderTime: '20:00',
  capoFret: 0,
  tuningPreset: 'standard',
};

export interface NoteStep {
  /** Guitar string number: 6 (low E) down to 1 (high e) */
  string: 1 | 2 | 3 | 4 | 5 | 6;
  /** Fret number: 0 = open string, 1..20 */
  fret: number;
  /** Recommended left-hand finger: 0 = open, 1 = index, 2 = middle, 3 = ring, 4 = pinky */
  finger: 0 | 1 | 2 | 3 | 4;
  /** Optional right-hand guidance: p/i/m/a (classical) or down/up (pick) */
  rightHand?: RightHandAction;
  /** Optional label or chord hint */
  label?: string;
  /** Relative beat duration (default 1 = quarter note) */
  beats?: number;
}

export interface Lesson {
  id: string;
  title: string;
  subtitle: string;
  category: LessonCategory;
  difficulty: DifficultyLevel;
  bpm: number;
  description: string;
  tips: string[];
  steps: NoteStep[];
  /** Optional recommended guitar types (all lessons remain playable on any guitar) */
  recommendedFor?: GuitarType[];
  isCustom?: boolean;
  createdAt?: string;
}

export interface NoteAttemptStat {
  string: number;
  fret: number;
  noteName: string;
  hits: number;
  misses: number;
  avgCentsOff: number;
  avgClarity: number;
}

export interface PracticeSession {
  id: string;
  lessonId: string;
  lessonTitle: string;
  category: LessonCategory;
  mode: 'wait' | 'metronome' | 'speed' | 'chords' | 'freeplay';
  bpm: number;
  durationSec: number;
  totalNotes: number;
  cleanHits: number;
  accuracy: number;           // 0 - 100
  avgClarity: number;         // 0 - 1
  avgCentsOff: number;        // absolute cents
  problemNotes: NoteAttemptStat[];
  createdAt: string;
}

export interface CreateSessionPayload {
  lessonId: string;
  lessonTitle: string;
  category: LessonCategory;
  mode: 'wait' | 'metronome' | 'speed' | 'chords' | 'freeplay';
  bpm: number;
  durationSec: number;
  totalNotes: number;
  cleanHits: number;
  accuracy: number;
  avgClarity: number;
  avgCentsOff: number;
  problemNotes: NoteAttemptStat[];
}

export interface RecordingItem {
  id: string;
  lessonId: string;
  lessonTitle: string;
  filename: string;
  mimeType: string;
  durationSec: number;
  sizeBytes: number;
  bpm: number;
  accuracy: number | null;
  avgClarity: number | null;
  notes: string;
  createdAt: string;
  audioUrl: string;
}

export interface ProgressStats {
  totalSessions: number;
  totalPracticeMinutes: number;
  streakDays: number;
  averageAccuracy: number;
  completedLessonIds: string[];
  /** Best clean BPM achieved per lesson/drill ID (accuracy >= 80%) */
  bestBpmByLesson: Record<string, number>;
  recentSessions: PracticeSession[];
  topProblemNotes: NoteAttemptStat[];
  dailyMinutes: { date: string; minutes: number; accuracy: number }[];
}

export interface ServerInfo {
  version: string;
  tlsEnabled: boolean;
  httpPort: number;
  httpsPort: number;
  serverHost: string;
  httpsUrl: string;
  caCertAvailable: boolean;
  caCertUrl: string;
  qrDataUrl?: string;
}

export interface AuthStatus {
  setupRequired: boolean;
  authenticated: boolean;
  username: string | null;
}

export type AiProviderPreset = 'ollama_local' | 'ollama_cloud' | 'deepseek' | 'openai' | 'custom';

export interface AiConfigPublic {
  enabled: boolean;
  provider: AiProviderPreset;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
  temperature: number;
}

export interface AiConfigUpdatePayload {
  enabled?: boolean;
  provider?: AiProviderPreset;
  baseUrl?: string;
  model?: string;
  /** Pass empty string only if intentionally clearing key; omit/undefined to keep existing */
  apiKey?: string;
  temperature?: number;
}

export interface AiAnalysisResponse {
  summary: string;
  strengths: string[];
  focusAreas: string[];
  nextSteps: string[];
  modelUsed: string;
}

export interface GuitarProTrackSummary {
  index: number;
  name: string;
  isPercussion: boolean;
  stringCount: number;
  noteCount: number;
  barCount: number;
  steps: NoteStep[];
}

export interface GuitarProParseResult {
  title: string;
  artist: string;
  bpm: number;
  tracks: GuitarProTrackSummary[];
}

export type DiaryMood = 'great' | 'good' | 'tired';

export interface DiaryEntry {
  id: string;
  mood: DiaryMood;
  text: string;
  lessonTitle: string;
  createdAt: string;
}

export interface ChordSong {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  capo: number;
  strummingPattern: string;
  /** Lyrics with inline chords like "[Am]Расцветали [Dm]яблони и [E]груши" */
  content: string;
  isBuiltin?: boolean;
  createdAt?: string;
}
