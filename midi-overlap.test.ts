import { expect, test } from 'vitest'
import { parseMidi } from 'midi-file'
import { MidiFile } from './midi'

interface RawNoteEvent {
  tick: number
  type: 'noteOn' | 'noteOff'
  channel: number
  note: number
  velocity: number
}

function singleTrack(payload: string): Uint8Array {
  const length = (payload.length / 2).toString(16).padStart(8, '0')
  return Uint8Array.from(
    Buffer.from(`4d546864000000060000000101e04d54726b${length}${payload}`, 'hex'),
  )
}

function rawNoteEvents(bytes: Uint8Array): RawNoteEvent[] {
  const parsed = parseMidi(bytes)
  const events: RawNoteEvent[] = []
  for (const track of parsed.tracks) {
    let tick = 0
    for (const event of track) {
      tick += event.deltaTime
      if (event.type !== 'noteOn' && event.type !== 'noteOff') continue
      events.push({
        tick,
        type: event.type,
        channel: event.channel + 1,
        note: event.noteNumber,
        velocity: event.velocity,
      })
    }
  }
  return events
}

const nestedInput = singleTrack('0099264008992743088927001089260000ff2f00')
const simultaneousInput = singleTrack('0099266400992750108926001089270000ff2f00')
const adjacentInput = singleTrack('0099264010892600009927501089270000ff2f00')
const disjointInput = singleTrack('0099264008892600089927501089270000ff2f00')

test.each([
  {
    name: 'nested intervals',
    input: nestedInput,
    expected: [
      { tick: 0, type: 'noteOn', channel: 10, note: 40, velocity: 64 },
      { tick: 8, type: 'noteOn', channel: 10, note: 40, velocity: 67 },
      { tick: 16, type: 'noteOff', channel: 10, note: 40, velocity: 0 },
      { tick: 32, type: 'noteOff', channel: 10, note: 40, velocity: 0 },
    ],
  },
  {
    name: 'simultaneous intervals',
    input: simultaneousInput,
    expected: [
      { tick: 0, type: 'noteOn', channel: 10, note: 40, velocity: 100 },
      { tick: 0, type: 'noteOn', channel: 10, note: 40, velocity: 80 },
      { tick: 16, type: 'noteOff', channel: 10, note: 40, velocity: 0 },
      { tick: 32, type: 'noteOff', channel: 10, note: 40, velocity: 0 },
    ],
  },
  {
    name: 'adjacent intervals',
    input: adjacentInput,
    expected: [
      { tick: 0, type: 'noteOn', channel: 10, note: 40, velocity: 64 },
      { tick: 16, type: 'noteOff', channel: 10, note: 40, velocity: 0 },
      { tick: 16, type: 'noteOn', channel: 10, note: 40, velocity: 80 },
      { tick: 32, type: 'noteOff', channel: 10, note: 40, velocity: 0 },
    ],
  },
  {
    name: 'disjoint intervals',
    input: disjointInput,
    expected: [
      { tick: 0, type: 'noteOn', channel: 10, note: 40, velocity: 64 },
      { tick: 8, type: 'noteOff', channel: 10, note: 40, velocity: 0 },
      { tick: 16, type: 'noteOn', channel: 10, note: 40, velocity: 80 },
      { tick: 32, type: 'noteOff', channel: 10, note: 40, velocity: 0 },
    ],
  },
])('preserves ordered raw starts and releases when merging $name to one pitch', ({ input, expected }) => {
  const midi = new MidiFile(input)
  const first = midi.remap({ 38: 40, 39: 40 }, 9)
  const second = midi.remap({ 38: 40, 39: 40 }, 9)

  expect(rawNoteEvents(first)).toEqual(expected)
  expect(second).toEqual(first)
  expect(midi.remap({}, 9)).toEqual(input)
})

test('preserves raw event timing when a mapped pitch collides with an unmapped pass-through pitch', () => {
  // Channel 10: unmapped 40 [0,32] vel 90, mapped 38 [8,16] vel 64.
  const input = singleTrack('0099285a08992640088926201089281000ff2f00')
  const output = new MidiFile(input).remap({ 38: 40 }, 9)

  expect(rawNoteEvents(output)).toEqual([
    { tick: 0, type: 'noteOn', channel: 10, note: 40, velocity: 90 },
    { tick: 8, type: 'noteOn', channel: 10, note: 40, velocity: 64 },
    { tick: 16, type: 'noteOff', channel: 10, note: 40, velocity: 32 },
    { tick: 32, type: 'noteOff', channel: 10, note: 40, velocity: 16 },
  ])
})

test('keeps the same destination pitch isolated per channel under scoped and all-channel remaps', () => {
  // Channel 10: 38 [0,32] vel 64; Channel 2: 38 [4,20] vel 80, 39 [8,16] vel 70.
  const input = singleTrack('00992640049126500491274608812700048126000c89260000ff2f00')
  const midi = new MidiFile(input)

  const scoped = midi.remap({ 38: 40, 39: 40 }, 9)
  expect(rawNoteEvents(scoped)).toEqual([
    { tick: 0, type: 'noteOn', channel: 10, note: 40, velocity: 64 },
    { tick: 4, type: 'noteOn', channel: 2, note: 38, velocity: 80 },
    { tick: 8, type: 'noteOn', channel: 2, note: 39, velocity: 70 },
    { tick: 16, type: 'noteOff', channel: 2, note: 39, velocity: 0 },
    { tick: 20, type: 'noteOff', channel: 2, note: 38, velocity: 0 },
    { tick: 32, type: 'noteOff', channel: 10, note: 40, velocity: 0 },
  ])

  const allChannels = midi.remap({ 38: 40, 39: 40 }, -1)
  expect(rawNoteEvents(allChannels)).toEqual([
    { tick: 0, type: 'noteOn', channel: 10, note: 40, velocity: 64 },
    { tick: 4, type: 'noteOn', channel: 2, note: 40, velocity: 80 },
    { tick: 8, type: 'noteOn', channel: 2, note: 40, velocity: 70 },
    { tick: 16, type: 'noteOff', channel: 2, note: 40, velocity: 0 },
    { tick: 20, type: 'noteOff', channel: 2, note: 40, velocity: 0 },
    { tick: 32, type: 'noteOff', channel: 10, note: 40, velocity: 0 },
  ])
})
