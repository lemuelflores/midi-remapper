import { INSTRUMENT_EQUIVALENTS, type Instruments } from "./mapping";

const NOTE_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
];

export function midiToNote(midi: number): string {
  const note = midi % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[note]}${octave}`;
}

export interface Mapping {
  [note: number]: number;
}

export type ResolutionKind = 'identity' | 'exact' | 'equivalent' | 'unknown' | 'unmatched';

export interface NoteResolution {
  note: number;
  target: number;
  sourceInstrument: string | null;
  targetInstrument: string | null;
  kind: ResolutionKind;
}

function buildTargetInstrumentMap(target: Instruments): Map<string, number> {
  const targetInstrumentNote = new Map<string, number>();

  // Ascending pitch order keeps the higher pitch as the canonical cross-kit target
  // when a kit defines alternative notes for one instrument (e.g. MM_GGD 43/45 -> 45).
  for (const [note, instrument] of Object.entries(target)) {
    targetInstrumentNote.set(instrument, parseInt(note, 10));
  }

  return targetInstrumentNote;
}

export function resolveMapping(
  input: Mapping,
  source: Instruments,
  target: Instruments,
): Map<number, NoteResolution> {
  const resolutions = new Map<number, NoteResolution>();

  // A preset can assign the same instrument to multiple pitches.
  if (source === target) {
    for (const [note, originalTargetNote] of Object.entries(input)) {
      const noteAsNum = parseInt(note, 10);
      const sourceInstrument = source[noteAsNum] ?? null;

      resolutions.set(noteAsNum, {
        note: noteAsNum,
        target: originalTargetNote,
        sourceInstrument,
        targetInstrument: target[originalTargetNote] ?? null,
        kind: sourceInstrument ? 'identity' : 'unknown',
      });
    }

    return resolutions;
  }

  const targetInstrumentNote = buildTargetInstrumentMap(target);

  for (const [note, originalTargetNote] of Object.entries(input)) {
    const noteAsNum = parseInt(note, 10);
    const sourceInstrument = source[noteAsNum] ?? null;

    if (!sourceInstrument) {
      resolutions.set(noteAsNum, {
        note: noteAsNum,
        target: originalTargetNote,
        sourceInstrument: null,
        targetInstrument: target[originalTargetNote] ?? null,
        kind: 'unknown',
      });
      continue;
    }

    const exactTarget = targetInstrumentNote.get(sourceInstrument);
    if (exactTarget !== undefined) {
      resolutions.set(noteAsNum, {
        note: noteAsNum,
        target: exactTarget,
        sourceInstrument,
        targetInstrument: sourceInstrument,
        kind: 'exact',
      });
      continue;
    }

    const equivalents = INSTRUMENT_EQUIVALENTS[sourceInstrument];
    let matchedEquivalent: { target: number; instrument: string } | null = null;

    if (equivalents) {
      for (const equivalent of equivalents) {
        const equivalentTarget = targetInstrumentNote.get(equivalent);
        if (equivalentTarget !== undefined) {
          matchedEquivalent = { target: equivalentTarget, instrument: equivalent };
          break;
        }
      }
    }

    if (matchedEquivalent) {
      resolutions.set(noteAsNum, {
        note: noteAsNum,
        target: matchedEquivalent.target,
        sourceInstrument,
        targetInstrument: matchedEquivalent.instrument,
        kind: 'equivalent',
      });
      continue;
    }

    resolutions.set(noteAsNum, {
      note: noteAsNum,
      target: originalTargetNote,
      sourceInstrument,
      targetInstrument: target[originalTargetNote] ?? null,
      kind: 'unmatched',
    });
  }

  return resolutions;
}

export function transformMapping(
  input: Mapping,
  source: Instruments,
  target: Instruments,
): Mapping {
  const output: Mapping = {};

  for (const [note, resolution] of resolveMapping(input, source, target)) {
    output[note] = resolution.target;
  }

  return output;
}

// This should do it for now.
// Ideally we would have a mapping of constants to names.
export function getName(constant: string): string {
  return constant
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
};

export function getLibraryName(constant: string) {
  switch (constant) {
    case 'gm':
      return 'General MIDI';
    case 'mm-ggd':
      return 'GGD Modern & Massive';
    case 'okw-ar-ggd':
      return 'GGD One Kit Wonder: Aggressive Rock'
    default:
      return 'Unknown';
  }
}
