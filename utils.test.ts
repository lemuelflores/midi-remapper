import { expect, test } from 'vitest'
import { generateMappingFromMIDI, remapMIDI, transformMapping } from './utils'
import { Midi } from '@tonejs/midi'
import { parseMidi } from 'midi-file'

test('it should remap correctly', () => {
  const sourceMapping = {
    1: 1,
  }

  const sourceNotes = {
    1: 'Kick',
  }

  const targetNotes = {
    3: 'Kick',
  }

  const output = transformMapping(sourceMapping, sourceNotes, targetNotes)

  expect(output[1], 'Should remap source note 1 to target note 3 (Kick)').toBe(3)
})

test('it should keep original note if not in source mapping', () => {
  const sourceMapping = {
    1: 1,
  }

  // Note 1 is missing from sourceNotes
  const sourceNotes = {
    3: 'Kick',
  }

  const targetNotes = {
    1: 'Kick',
  }

  const output = transformMapping(sourceMapping, sourceNotes, targetNotes)

  expect(output[1], 'Should keep original note 1').toBe(1)
})

test('it should keep original note if not in target mapping', () => {
  const sourceMapping = {
    1: 1,
  }

  const sourceNotes = {
    1: 'Kick',
  }

  // Note 1 is missing from targetNotes
  const targetNotes = {
    3: 'Snare',
  }

  const output = transformMapping(sourceMapping, sourceNotes, targetNotes)

  expect(output[1], 'Should keep original note 1').toBe(1)
})

test('it should keep original note if not in source or target mapping', () => {
  const sourceMapping = {
    1: 1,
  }

  const sourceNotes = {
    3: 'Kick',
  }

  const targetNotes = {
    4: 'Snare',
  }

  const output = transformMapping(sourceMapping, sourceNotes, targetNotes)

  expect(output[1], 'Should keep original note 3').toBe(1)
})

test('it should generate mapping from MIDI', () => {
  const midi = new Midi()
  const track = midi.addTrack()

  track.addNote({
    midi: 60,
    time: 0,
    duration: 1,
  })

  track.addNote({
    midi: 61,
    time: 1,
    duration: 1,
  })

  const mapping = generateMappingFromMIDI(midi)

  expect(mapping[60], 'Should have note 60').toBe(60)
  expect(mapping[61], 'Should have note 61').toBe(61)
})

test('it should generate remapped MIDI', () => {
  const midi = new Midi()
  const track = midi.addTrack()

  track.addNote({
    midi: 60,
    time: 0,
    duration: 1,
  })

  track.addNote({
    midi: 61,
    time: 1,
    duration: 1,
  })

  const mapping = {
    60: 1,
  }

  const newMidi = remapMIDI(midi, mapping)

  expect(newMidi.tracks[0].notes[0].midi, 'Should remap 60 to 1').toBe(1)
  expect(newMidi.tracks[0].notes[1].midi, 'Should keep 61').toBe(61)
})

function midiFromHex(hex: string): Midi {
  return new Midi(Uint8Array.from(Buffer.from(hex, 'hex')))
}

function serializedPitches(bytes: Uint8Array) {
  return parseMidi(bytes).tracks.flatMap((track) => track.flatMap((event) =>
    event.type === 'noteOn' || event.type === 'noteOff'
      ? [[event.channel + 1, event.type, event.noteNumber]]
      : []
  ))
}

const band = '4d546864000000060000000101e04d54726b0000001c' +
  '009926640091265000912a40108926200081260000812a0000ff2f00'
const multiple = '4d546864000000060001000401e04d54726b0000000400ff2f00' +
  '4d54726b0000000c009926402089260000ff2f00' +
  '4d54726b0000000c009926402089260000ff2f00' +
  '4d54726b0000000c009126402081260000ff2f00'
const outerChannels = '4d546864000000060000000101e04d54726b00000013' +
  '00902640002600009f2640208f260000ff2f00'

test.each([
  { name: 'selected channel in band', hex: band, channel: 9, drum: 37, bass: 38 },
  { name: 'All channels in band', hex: band, channel: -1, drum: 37, bass: 37 },
  { name: 'absent channel in band', hex: band, channel: 8, drum: 38, bass: 38 },
])('exports only eligible starts and releases for $name', ({ hex, channel, drum, bass }) => {
  const output = remapMIDI(midiFromHex(hex), { 38: 37 }, channel).toArray()

  expect(serializedPitches(output)).toEqual([
    [10, 'noteOn', drum], [10, 'noteOff', drum],
    [2, 'noteOn', bass], [2, 'noteOn', 42], [2, 'noteOff', bass], [2, 'noteOff', 42],
  ])
})

test('exports both targeted tracks without changing a shared pitch on a third track', () => {
  const output = remapMIDI(midiFromHex(multiple), { 38: 0 }, 9).toArray()

  expect(serializedPitches(output)).toEqual([
    [10, 'noteOn', 0], [10, 'noteOff', 0],
    [10, 'noteOn', 0], [10, 'noteOff', 0],
    [2, 'noteOn', 38], [2, 'noteOff', 38],
  ])
})

test.each([
  { channel: 1, first: 0, last: 38 },
  { channel: 16, first: 38, last: 0 },
])('targets Channel $channel with a running-status velocity-zero release in the input', ({ channel, first, last }) => {
  const output = remapMIDI(midiFromHex(outerChannels), { 38: 0 }, channel - 1).toArray()

  expect(serializedPitches(output)).toEqual([
    [1, 'noteOn', first], [1, 'noteOff', first],
    [16, 'noteOn', last], [16, 'noteOff', last],
  ])
})

test('exports repeatably from the original pitches', () => {
  const input = midiFromHex(band)
  const mapping = { 38: 37, 37: 36 }

  const first = remapMIDI(input, mapping, 9).toArray()
  const second = remapMIDI(input, mapping, 9).toArray()

  expect(second).toEqual(first)
  expect(serializedPitches(remapMIDI(input, {}).toArray())).toEqual([
    [10, 'noteOn', 38], [10, 'noteOff', 38],
    [2, 'noteOn', 38], [2, 'noteOn', 42], [2, 'noteOff', 38], [2, 'noteOff', 42],
  ])
})
