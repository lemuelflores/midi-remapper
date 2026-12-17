import { expect, test } from 'vitest'
import { getLibraryName, resolveMapping, transformMapping, type Mapping } from './utils'
import {
  ACOUSTIC_BASS_DRUM,
  CRASH_1,
  CRASH_2,
  CRASH_L,
  CRASH_R,
  GENERAL_MIDI,
  HAT_PEDAL,
  HAT_PEDAL_CHICK,
  KICK,
  MM_GGD,
  OKW_AR_GGD,
  RIDE_1,
  RIDE_TIP,
  SIDE_STICK,
  SNARE_ELECTRIC,
  TOM_FLOOR_LOW,
  type Instruments,
} from './mapping'
import { MidiFile } from './midi'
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
  const midi = midiFromHex(singleTrack('00903c4020803c0000903d4020803d0000ff2f00'))
  const mapping = midi.generateMapping()

  expect(mapping[60], 'Should have note 60').toBe(60)
  expect(mapping[61], 'Should have note 61').toBe(61)
})

test('it should generate remapped MIDI', () => {
  const midi = midiFromHex(singleTrack('00903c4020803c0000903d4020803d0000ff2f00'))
  const output = midi.remap({ 60: 1 })

  expect(serializedPitches(output)).toEqual([
    [1, 'noteOn', 1], [1, 'noteOff', 1],
    [1, 'noteOn', 61], [1, 'noteOff', 61],
  ])
})

function singleTrack(payload: string) {
  const length = (payload.length / 2).toString(16).padStart(8, '0')
  return `4d546864000000060000000101e04d54726b${length}${payload}`
}

function midiFromHex(hex: string): MidiFile {
  return new MidiFile(Buffer.from(hex, 'hex'))
}

test.each([
  { name: 'General MIDI', kit: GENERAL_MIDI },
  { name: 'Modern & Massive', kit: MM_GGD },
  { name: 'One Kit Wonder: Aggressive Rock', kit: OKW_AR_GGD },
])('exports all 128 pitches unchanged when both presets are $name', ({ kit }) => {
  const notes = Array.from({ length: 128 }, (_, pitch) => {
    const key = pitch.toString(16).padStart(2, '0')
    return `0092${key}642082${key}20`
  }).join('')
  const original = singleTrack(`${notes}00ff2f00`)
  const midi = midiFromHex(original)
  const mapping = transformMapping(midi.generateMapping(2), kit, kit)

  expect(mapping[43]).toBe(43)
  expect(Buffer.from(midi.remap(mapping, 2)).toString('hex')).toBe(original)
})

test('preserves target pitch zero instead of treating it as absent', () => {
  const output = transformMapping({ 38: 38 }, { 38: 'snare_hit' }, { 0: 'snare_hit' })

  expect(output[38]).toBe(0)
})

test.each<{
  name: string
  source: Instruments
  target: Instruments
  pitch: number
  expected: number
  matched: boolean
}>([
  { name: 'same-kit MM 43 duplicate instrument', source: MM_GGD, target: MM_GGD, pitch: 43, expected: 43, matched: true },
  { name: 'same-kit MM 45 duplicate instrument', source: MM_GGD, target: MM_GGD, pitch: 45, expected: 45, matched: true },
  { name: 'cross-kit GM 38 snare match', source: GENERAL_MIDI, target: MM_GGD, pitch: 38, expected: 37, matched: true },
  { name: 'cross-kit GM 41 floor tom duplicate target', source: GENERAL_MIDI, target: MM_GGD, pitch: 41, expected: 45, matched: true },
  { name: 'cross-kit GM 49 equivalent crash match', source: GENERAL_MIDI, target: MM_GGD, pitch: 49, expected: 58, matched: true },
  { name: 'cross-kit GM 51 equivalent ride match', source: GENERAL_MIDI, target: MM_GGD, pitch: 51, expected: 73, matched: true },
  { name: 'cross-kit GM 37 unmatched occupied slot', source: GENERAL_MIDI, target: MM_GGD, pitch: 37, expected: 37, matched: false },
  { name: 'cross-kit GM 40 unmatched absent slot', source: GENERAL_MIDI, target: MM_GGD, pitch: 40, expected: 40, matched: false },
  { name: 'cross-kit GM 82 undefined source pitch', source: GENERAL_MIDI, target: MM_GGD, pitch: 82, expected: 82, matched: false },
])('keeps preview resolution aligned with preset destination for $name', ({ source, target, pitch, expected, matched }) => {
  const resolution = resolveMapping({ [pitch]: pitch }, source, target).get(pitch)
  const resolved = transformMapping({ [pitch]: pitch }, source, target)

  expect(resolution?.kind === 'identity' || resolution?.kind === 'exact' || resolution?.kind === 'equivalent').toBe(matched)
  expect(resolution?.target).toBe(expected)
  expect(resolved[pitch]).toBe(expected)
})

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
  const output = midiFromHex(hex).remap({ 38: 37 }, channel)

  expect(serializedPitches(output)).toEqual([
    [10, 'noteOn', drum], [2, 'noteOn', bass], [2, 'noteOn', 42],
    [10, 'noteOff', drum], [2, 'noteOff', bass], [2, 'noteOff', 42],
  ])
})

test('exports both targeted tracks without changing a shared pitch on a third track', () => {
  const output = midiFromHex(multiple).remap({ 38: 0 }, 9)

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
  const output = midiFromHex(outerChannels).remap({ 38: 0 }, channel - 1)

  expect(serializedPitches(output)).toEqual([
    [1, 'noteOn', first], [1, 'noteOff', first],
    [16, 'noteOn', last], [16, 'noteOff', last],
  ])
})

test('exports repeatably from the original pitches', () => {
  const input = midiFromHex(band)
  const mapping = { 38: 37, 37: 36 }

  const first = input.remap(mapping, 9)
  const second = input.remap(mapping, 9)

  expect(second).toEqual(first)
  expect(Buffer.from(input.remap({})).toString('hex')).toBe(band)
})

test('keeps the source independent of both input and output arrays', () => {
  const bytes = Buffer.from(band, 'hex')
  const midi = new MidiFile(bytes)
  const output = midi.remap({ 38: 37 }, 9)
  bytes.fill(0)
  output.fill(0)

  expect(Buffer.from(midi.remap({})).toString('hex')).toBe(band)
})

const expressive = '4d546864000000060000000101e04d54726b0000003f' +
  '00ff5902000000ff58040603240800ff510307a12000f0030102f700b904410099266403e1704200a1261a00d12f0089263701b97f0000b97b00830fff2f00'

test.each<{ name: string; mapping: Mapping }>([
  { name: 'empty map', mapping: {} },
  { name: 'explicit identity', mapping: { 38: 38 } },
])('preserves the original expressive MIDI with an $name', ({ mapping }) => {
  const output = midiFromHex(expressive).remap(mapping)

  expect(Buffer.from(output).toString('hex')).toBe(expressive)
})

test('changes only the scoped start and release bytes in a mixed-channel track', () => {
  const output = midiFromHex(band).remap({ 38: 37 }, 9)
  const expected = Buffer.from(band, 'hex')
  expected[24] = 37
  expected[36] = 37

  expect(output).toEqual(Uint8Array.from(expected))
})

test('retains running status, opaque payloads and simultaneous events through pitch swaps and chains', () => {
  const original = singleTrack(
    '00ff7f039900ff00f70389270000990064007f6400266400276400286400a9265000890037007f20009926000027000028008360ff2f00',
  )
  const expected = singleTrack(
    '00ff7f039900ff00f70389270000997f6400006400276400286400266400a9265000897f37000020009927000028000026008360ff2f00',
  )
  const output = midiFromHex(original).remap({ 0: 127, 127: 0, 38: 39, 39: 40, 40: 38 }, 9)

  expect(Buffer.from(output).toString('hex')).toBe(expected)
  expect(new MidiFile(output).remap({})).toEqual(output)
})

function formatOne(...tracks: string[]): string {
  const count = tracks.length.toString(16).padStart(4, '0')
  const chunks = tracks.map(payload => {
    const length = (payload.length / 2).toString(16).padStart(8, '0')
    return `4d54726b${length}${payload}`
  })
  return `4d546864000000060001${count}01e0${chunks.join('')}`
}

const metadataConductor = '00ff0303474d31' + '00ff580406032406' + '50ff06044f70656e' + '00ff2f00'
const metadataBass = '00ff030442617373' + '00912650' + '10ff0603c38521' + '10812620' + '40ff2f00'

function metadataMidi(drumPitch = '26'): string {
  const drums = [
    '00ff03054472c3bc6d', // Track name with non-ASCII bytes
    '0cff0504636166e9', // Track-local lyric at tick 12
    `0499${drumPitch}64`,
    '10ff7f8100' + '992664892636ff80'.repeat(16), // 128-byte sequencer-specific payload
    '00ff6005ff99264080', // Unknown meta type at the same tick
    '08f0047d2627f7',
    '00f708992664892626ff00', // F7 escape containing note-like bytes
    `0889${drumPitch}37`,
    '00ff2f00',
  ].join('')
  return formatOne(metadataConductor, drums, metadataBass)
}

test.each<{ name: string; mapping: Mapping }>([
  { name: 'empty map', mapping: {} },
  { name: 'explicit identity', mapping: { 38: 38 } },
])('keeps multitrack metadata byte-identical with an $name', ({ mapping }) => {
  const source = metadataMidi()

  expect(Buffer.from(midiFromHex(source).remap(mapping, 9)).toString('hex')).toBe(source)
})

test('preserves track-local and opaque bytes while editing only the targeted drum notes', () => {
  const midi = midiFromHex(metadataMidi())
  const mapping = { 38: 37, 37: 36 }
  const expected = metadataMidi('25')

  const output = midi.remap(mapping, 9)

  expect(Buffer.from(output).toString('hex')).toBe(expected)
  expect(midi.remap(mapping, 9)).toEqual(output)
  expect(new MidiFile(output).remap({})).toEqual(output)
})

test.each([
  { name: 'unknown meta payload overrunning its track', track: '00ff6005992640', error: 'extends past the end' },
  { name: 'F7 payload overrunning its track', track: '00f78100992640', error: 'extends past the end' },
  { name: 'meta payload length longer than four bytes', track: '00ff7f8180808000ff2f00', error: 'exceeds four bytes' },
  { name: 'unterminated SysEx payload length', track: '00f081', error: 'extends past the end' },
])('rejects $name without reading into the next track', ({ track, error }) => {
  expect(() => midiFromHex(formatOne(track, metadataBass))).toThrow(error)
})

test('discovers notes across program changes without including non-note data in the preview', () => {
  const midi = midiFromHex(singleTrack('0091264010c12220812610009127433081271000b5407f00ff2f00'))

  expect(midi.channels).toEqual([1])
  expect(midi.noteCount).toBe(2)
  expect(midi.noteTrackCount).toBe(1)
  expect(midi.generateMapping(1)).toEqual({ 38: 38, 39: 39 })
  expect(midi.generateMapping(5)).toEqual({})
})

test('preserves the audit C-major key signature through two identity exports', () => {
  const input = singleTrack('00ff59020000009926642089260000ff2f00')
  const first = midiFromHex(input).remap({})
  const second = new MidiFile(first).remap({})

  expect(Buffer.from(first).toString('hex')).toBe(input)
  expect(Buffer.from(second).toString('hex')).toBe(input)
})

function keySignatureSweep() {
  return Array.from({ length: 15 }, (_, index) => {
    const sharpsOrFlats = index - 7
    const signedByte = (sharpsOrFlats & 0xff).toString(16).padStart(2, '0')
    // Major and minor, each 128 ticks after the preceding event.
    return `8100ff5902${signedByte}008100ff5902${signedByte}01`
  }).join('')
}

test.each([
  { name: 'every legal key and mode at distinct ticks', keyEvents: keySignatureSweep() },
  { name: 'no key signatures', keyEvents: '' },
])('preserves $name through two edited exports', ({ keyEvents }) => {
  // Both channels start at pitch 38; only Channel 10 is targeted.
  const input = singleTrack(`0099266400912650${keyEvents}208926202081260000ff2f00`)
  const expectedFirst = singleTrack(`0099256400912650${keyEvents}208925202081260000ff2f00`)
  const expectedSecond = singleTrack(`0099246400912650${keyEvents}208924202081260000ff2f00`)
  const midi = midiFromHex(input)
  const first = midi.remap({ 38: 37 }, 9)
  const second = new MidiFile(first).remap({ 37: 36 }, 9)

  expect(Buffer.from(midi.remap({})).toString('hex')).toBe(input)
  expect(Buffer.from(first).toString('hex')).toBe(expectedFirst)
  expect(midi.remap({ 38: 37 }, 9)).toEqual(first)
  expect(Buffer.from(second).toString('hex')).toBe(expectedSecond)
})

test.each([
  {
    name: 'two timed program changes',
    payload: '00c119009126402081261004c122109127433081271000ff2f00',
    pitchOffsets: [27, 31],
  },
  {
    name: 'a note crossing a program change',
    payload: '0091264010c12220812610009127433081271000ff2f00',
    pitchOffsets: [24, 31],
  },
  {
    name: 'same-tick bank select before a program change and an unselected channel sharing the pitch',
    payload: '009126400092265010b1001200b1203400c1222081261000822620009127433081271000ff2f00',
    pitchOffsets: [24, 43],
  },
  {
    name: 'no incoming program changes',
    payload: '00912640009226503081261000822620009127433081271000ff2f00',
    pitchOffsets: [24, 32],
  },
])('preserves the event stream with $name', ({ payload, pitchOffsets }) => {
  const original = singleTrack(payload)
  const midi = midiFromHex(original)
  const expected = Uint8Array.from(Buffer.from(original, 'hex'))
  for (const offset of pitchOffsets) expected[offset] = 37

  expect(Buffer.from(midi.remap({}, 1)).toString('hex')).toBe(original)
  expect(midi.remap({ 38: 37 }, 1)).toEqual(expected)
})

const conductor = '00ff2f00'
const drumsAndBass = '009926640091265000912a40108926200081260000812a0000ff2f00'

test.each([
  {
    name: 'Channel 6 sustain after a conductor track',
    hex: formatOne(conductor, '00b5407f00ff2f00', '009926402089260000ff2f00'),
    noteChannels: [9],
    drumOffsets: [52, 56],
  },
  {
    name: 'mixed controller channels with a running-status sustain-off',
    hex: formatOne(conductor, '03b5407f00400000b2402605bf407f00ff2f00', drumsAndBass),
    noteChannels: [1, 9],
    drumOffsets: [63, 75],
  },
  {
    name: 'a controller-only first track',
    hex: formatOne('04b5407f10b5400000ff2f00', drumsAndBass),
    noteChannels: [1, 9],
    drumOffsets: [44, 56],
  },
])('keeps $name intact without making controller channels selectable', ({ hex, noteChannels, drumOffsets }) => {
  const midi = midiFromHex(hex)
  const expected = Buffer.from(hex, 'hex')
  for (const offset of drumOffsets) expected[offset] = 37

  expect(Buffer.from(midi.remap({}, 9)).toString('hex')).toBe(hex)
  expect(Buffer.from(midi.remap({ 38: 37 }, 9))).toEqual(expected)
  expect(Buffer.from(midi.remap({ 38: 37 }, 5)).toString('hex')).toBe(hex)
  expect(midi.channels).toEqual(noteChannels)
  expect(midi.generateMapping(5)).toEqual({})
})

test.each([
  { name: 'chunk', hex: singleTrack('009926402089260000ff2f00').slice(0, -2), error: 'Truncated MIDI chunk' },
  { name: 'payload', hex: singleTrack('00ff7f05ffff'), error: 'extends past the end' },
  { name: 'delta', hex: singleTrack('818181810000ff2f00'), error: 'exceeds four bytes' },
  { name: 'running status after a meta event', hex: singleTrack('0099264000ff010000260000ff2f00'), error: 'no running status' },
  { name: 'channel event containing a status in place of velocity', hex: singleTrack('0099268900ff2f00'), error: 'Invalid MIDI event data byte' },
])('rejects a malformed $name without exporting partial data', ({ hex, error }) => {
  expect(() => midiFromHex(hex)).toThrow(error)
})

test.each([
  { name: 'a complete note without End of Track', hex: singleTrack('0099264020892600'), error: 'Missing MIDI end-of-track event' },
  { name: 'a zero-byte track', hex: singleTrack(''), error: 'Missing MIDI end-of-track event' },
  { name: 'a nonempty End of Track payload', hex: singleTrack('00ff2f0100'), error: 'Invalid MIDI end-of-track event' },
  { name: 'events after End of Track', hex: singleTrack('00ff2f0000992640'), error: 'Invalid MIDI end-of-track event' },
  { name: 'a missing declared track', hex: singleTrack('00ff2f00').replace('0600000001', '0600010002'), error: 'track count does not match' },
  { name: 'invalid header bytes', hex: '626164', error: 'Missing MIDI header' },
  { name: 'a short header declaration', hex: singleTrack('00ff2f00').replace('00000006', '00000005'), error: 'Invalid MIDI header length' },
  { name: 'a meta length longer than four bytes', hex: singleTrack('00ff7f818181810000ff2f00'), error: 'exceeds four bytes' },
])('rejects $name before it can be exported', ({ hex, error }) => {
  expect(() => midiFromHex(hex)).toThrow(error)
})

test('accepts a track with just End of Track and no notes', () => {
  const original = singleTrack('00ff2f00')
  const midi = midiFromHex(original)

  expect(midi.noteCount).toBe(0)
  expect(midi.generateMapping()).toEqual({})
  expect(Buffer.from(midi.remap({})).toString('hex')).toBe(original)
})

test('preserves an intact unmatched attack and release through scoped repeat exports', () => {
  const original = singleTrack('00992640208926000099284000892920009128400081280000ff2f00')
  const expected = singleTrack('009926402089260000992b4000892c20009128400081280000ff2f00')
  const midi = midiFromHex(original)

  expect(midi.generateMapping(9)).toEqual({ 38: 38, 40: 40, 41: 41 })
  expect(Buffer.from(midi.remap({})).toString('hex')).toBe(original)
  expect(Buffer.from(midi.remap({ 40: 43, 41: 44 }, 9)).toString('hex')).toBe(expected)
  expect(Buffer.from(midi.remap({ 40: 43, 41: 44 }, 9)).toString('hex')).toBe(expected)
})

test('remaps overlapping starts of the same pitch without pairing or reordering events', () => {
  const original = singleTrack('0099264008992643088926001089260000ff2f00')
  const expected = singleTrack('0099254008992543088925001089250000ff2f00')

  expect(Buffer.from(midiFromHex(original).remap({ 38: 37 }, 9)).toString('hex')).toBe(expected)
})

test('rejects a destination outside the MIDI pitch range', () => {
  expect(() => midiFromHex(band).remap({ 38: 128 }, 9)).toThrow('Invalid MIDI pitch')
})

test.each([
  {
    name: 'GM -> MM',
    source: GENERAL_MIDI,
    target: MM_GGD,
    expected: { 35: 36, 44: 55, 49: 58, 51: 73, 57: 61 },
    kinds: { 35: 'equivalent', 44: 'equivalent', 49: 'equivalent', 51: 'equivalent', 57: 'equivalent' },
    targets: { 35: KICK, 44: HAT_PEDAL_CHICK, 49: CRASH_L, 51: RIDE_TIP, 57: CRASH_R },
  },
  {
    name: 'GM -> OKW',
    source: GENERAL_MIDI,
    target: OKW_AR_GGD,
    expected: { 35: 36, 44: 55, 49: 58, 51: 73, 57: 61 },
    kinds: { 35: 'equivalent', 44: 'equivalent', 49: 'equivalent', 51: 'equivalent', 57: 'equivalent' },
    targets: { 35: KICK, 44: HAT_PEDAL_CHICK, 49: CRASH_L, 51: RIDE_TIP, 57: CRASH_R },
  },
  {
    name: 'MM -> GM',
    source: MM_GGD,
    target: GENERAL_MIDI,
    expected: { 36: 36, 55: 44, 58: 49, 61: 57, 73: 51 },
    kinds: { 36: 'exact', 55: 'equivalent', 58: 'equivalent', 61: 'equivalent', 73: 'equivalent' },
    targets: { 36: KICK, 55: HAT_PEDAL, 58: CRASH_1, 61: CRASH_2, 73: RIDE_1 },
  },
  {
    name: 'OKW -> GM',
    source: OKW_AR_GGD,
    target: GENERAL_MIDI,
    expected: { 36: 36, 55: 44, 58: 49, 61: 57, 73: 51 },
    kinds: { 36: 'exact', 55: 'equivalent', 58: 'equivalent', 61: 'equivalent', 73: 'equivalent' },
    targets: { 36: KICK, 55: HAT_PEDAL, 58: CRASH_1, 61: CRASH_2, 73: RIDE_1 },
  },
])('resolves approved equivalent articulations for $name', ({ source, target, expected, kinds, targets }) => {
  const input: Mapping = Object.fromEntries(Object.keys(expected).map((note) => [Number(note), Number(note)]))
  const resolved = resolveMapping(input, source, target)

  expect(transformMapping(input, source, target)).toEqual(expected)
  for (const [noteKey, expectedTarget] of Object.entries(expected)) {
    const note = Number(noteKey)
    expect(resolved.get(note)).toMatchObject({
      note,
      target: expectedTarget,
      targetInstrument: targets[note as keyof typeof targets],
      kind: kinds[note as keyof typeof kinds],
    })
  }
})

test('uses canonical MM_GGD floor tom 45 cross-kit while preserving same-kit identity for 43 and 45', () => {
  expect(transformMapping({ 41: 41 }, GENERAL_MIDI, MM_GGD)).toEqual({ 41: 45 })
  expect(transformMapping({ 41: 41 }, GENERAL_MIDI, OKW_AR_GGD)).toEqual({ 41: 45 })
  expect(transformMapping({ 45: 45 }, OKW_AR_GGD, MM_GGD)).toEqual({ 45: 45 })
  expect(transformMapping({ 43: 43, 45: 45 }, MM_GGD, OKW_AR_GGD)).toEqual({ 43: 45, 45: 45 })
  expect(transformMapping({ 43: 43, 45: 45 }, MM_GGD, GENERAL_MIDI)).toEqual({ 43: 41, 45: 41 })

  const mmIdentity = resolveMapping({ 43: 43, 45: 45 }, MM_GGD, MM_GGD)
  expect(mmIdentity.get(43)).toMatchObject({ target: 43, sourceInstrument: TOM_FLOOR_LOW, kind: 'identity' })
  expect(mmIdentity.get(45)).toMatchObject({ target: 45, sourceInstrument: TOM_FLOOR_LOW, kind: 'identity' })

  const gmIdentity = resolveMapping({ 35: 35, 36: 36 }, GENERAL_MIDI, GENERAL_MIDI)
  expect(gmIdentity.get(35)).toMatchObject({ target: 35, sourceInstrument: ACOUSTIC_BASS_DRUM, kind: 'identity' })
  expect(gmIdentity.get(36)).toMatchObject({ target: 36, sourceInstrument: KICK, kind: 'identity' })
})

test('prefers exact instrument matches over equivalents when both exist in the target kit', () => {
  const source: Instruments = { 49: CRASH_1, 36: KICK }
  const target: Instruments = { 10: CRASH_1, 58: CRASH_L, 35: ACOUSTIC_BASS_DRUM, 36: KICK }
  const resolved = resolveMapping({ 49: 49, 36: 36 }, source, target)

  expect(resolved.get(49)).toMatchObject({ target: 10, targetInstrument: CRASH_1, kind: 'exact' })
  expect(resolved.get(36)).toMatchObject({ target: 36, targetInstrument: KICK, kind: 'exact' })
})

test.each([
  { name: 'GM -> MM', target: MM_GGD },
  { name: 'GM -> OKW', target: OKW_AR_GGD },
])('keeps unapproved GM hits unmatched and undefined pitches unknown for $name', ({ target }) => {
  const input: Mapping = { 37: 37, 40: 40, 47: 47, 82: 82 }
  const resolved = resolveMapping(input, GENERAL_MIDI, target)

  expect(transformMapping(input, GENERAL_MIDI, target)).toEqual({ 37: 37, 40: 40, 47: 47, 82: 82 })
  expect(resolved.get(37)).toMatchObject({ target: 37, sourceInstrument: SIDE_STICK, kind: 'unmatched' })
  expect(resolved.get(40)).toMatchObject({ target: 40, sourceInstrument: SNARE_ELECTRIC, kind: 'unmatched' })
  expect(resolved.get(47)).toMatchObject({ target: 47, kind: 'unmatched' })
  expect(resolved.get(82)).toMatchObject({ target: 82, sourceInstrument: null, kind: 'unknown' })
})

test.each([
  { name: 'GM -> GM', source: GENERAL_MIDI, target: GENERAL_MIDI, identity: 47, exact: 0, equivalent: 0, unmatched: 0, changed: 0 },
  { name: 'GM -> MM', source: GENERAL_MIDI, target: MM_GGD, identity: 0, exact: 9, equivalent: 5, unmatched: 33, changed: 13 },
  { name: 'GM -> OKW', source: GENERAL_MIDI, target: OKW_AR_GGD, identity: 0, exact: 8, equivalent: 5, unmatched: 34, changed: 12 },
  { name: 'MM -> GM', source: MM_GGD, target: GENERAL_MIDI, identity: 0, exact: 10, equivalent: 4, unmatched: 14, changed: 13 },
  { name: 'MM -> MM', source: MM_GGD, target: MM_GGD, identity: 28, exact: 0, equivalent: 0, unmatched: 0, changed: 0 },
  { name: 'MM -> OKW', source: MM_GGD, target: OKW_AR_GGD, identity: 0, exact: 22, equivalent: 0, unmatched: 6, changed: 2 },
  { name: 'OKW -> GM', source: OKW_AR_GGD, target: GENERAL_MIDI, identity: 0, exact: 8, equivalent: 4, unmatched: 10, changed: 11 },
  { name: 'OKW -> MM', source: OKW_AR_GGD, target: MM_GGD, identity: 0, exact: 21, equivalent: 0, unmatched: 1, changed: 1 },
  { name: 'OKW -> OKW', source: OKW_AR_GGD, target: OKW_AR_GGD, identity: 22, exact: 0, equivalent: 0, unmatched: 0, changed: 0 },
])('maintains expected nine-pair census counts for $name', ({ source, target, identity, exact, equivalent, unmatched, changed }) => {
  const input: Mapping = Object.fromEntries(Object.keys(source).map((note) => [Number(note), Number(note)]))
  const resolved = resolveMapping(input, source, target)
  const transformed = transformMapping(input, source, target)

  const counts = { identity: 0, exact: 0, equivalent: 0, unmatched: 0, unknown: 0 }
  let pitchChanges = 0

  for (const [note, resolution] of resolved) {
    counts[resolution.kind]++
    expect(transformed[note]).toBe(resolution.target)
    if (resolution.target !== note) {
      pitchChanges++
    }
  }

  expect(counts).toEqual({ identity, exact, equivalent, unmatched, unknown: 0 })
  expect(pitchChanges).toBe(changed)
})

test('exports approved equivalents, unmatched pass-throughs and manual overrides with channel isolation', () => {
  // Channel 10: 35 (acoustic bass drum), 37 (side stick), 38 (snare), 49 (crash 1), 51 (ride 1), 82 (unknown)
  // Channel 2 negative control: 49
  const original = singleTrack(
    '00992364009925640099266400993164009131500099336400995264' +
    '0089232000892520008926200089312000813100008933200089522000ff2f00',
  )
  const midi = midiFromHex(original)
  const preset = transformMapping(midi.generateMapping(9), GENERAL_MIDI, MM_GGD)

  expect(preset).toEqual({ 35: 36, 37: 37, 38: 37, 49: 58, 51: 73, 82: 82 })

  const expectedPreset = singleTrack(
    '00992464009925640099256400993a64009131500099496400995264' +
    '00892420008925200089252000893a2000813100008949200089522000ff2f00',
  )
  expect(Buffer.from(midi.remap(preset, 9)).toString('hex')).toBe(expectedPreset)

  const overridden = { ...preset, 49: 0 }
  const expectedOverride = singleTrack(
    '00992464009925640099256400990064009131500099496400995264' +
    '0089242000892520008925200089002000813100008949200089522000ff2f00',
  )
  expect(Buffer.from(midi.remap(overridden, 9)).toString('hex')).toBe(expectedOverride)
})

const smpte = '4d5468640000000600000001e7284d54726b0000000c009926402089260000ff2f00'
const type2 = '4d546864000000060002000201e0' +
  '4d54726b0000000c009926402089260000ff2f00' +
  '4d54726b0000000c009127402081270000ff2f00'
const running = singleTrack('0099264020260000ff2f00')
const tempo960 = '4d546864000000060000000103c0' +
  '4d54726b0000001a00ff510307a1200c9f267837ff5103061a80648f260000ff2f00'

test.each([
  { name: 'SMPTE −25 fps', hex: smpte, channel: 9, offsets: [24, 28] },
  { name: 'SMPTE −24 fps', hex: smpte.replace('e728', 'e828'), channel: 9, offsets: [24, 28] },
  { name: 'SMPTE −29 drop-frame', hex: smpte.replace('e728', 'e328'), channel: 9, offsets: [24, 28] },
  { name: 'SMPTE −30 fps', hex: smpte.replace('e728', 'e228'), channel: 9, offsets: [24, 28] },
  { name: 'Format 2 independent sequences', hex: type2, channel: 9, offsets: [24, 28] },
  { name: 'Format 0 at 480 PPQ with running status', hex: running, channel: 9, offsets: [24, 27] },
  { name: 'Format 1 at 480 PPQ with a shared pitch on another channel', hex: multiple, channel: 9, offsets: [36, 40, 56, 60] },
  { name: 'Format 0 at 960 PPQ with tempo changes', hex: tempo960, channel: 15, offsets: [31, 42] },
])('preserves the entire file except for scoped pitches in $name', ({ hex, channel, offsets }) => {
  const original = Buffer.from(hex, 'hex')
  const expected = Buffer.from(original)
  for (const offset of offsets) expected[offset] = 37

  const midi = new MidiFile(original)
  const edited = midi.remap({ 38: 37 }, channel)

  expect(Buffer.from(midi.remap({}))).toEqual(original)
  expect(Buffer.from(edited)).toEqual(expected)
  expect(midi.remap({ 38: 37 }, channel)).toEqual(edited)
  expect(new MidiFile(edited).remap({})).toEqual(edited)
})

test.each([
  { name: 'zero PPQ', hex: running.replace('01e0', '0000'), error: 'Invalid MIDI PPQ division' },
  { name: 'zero ticks per SMPTE frame', hex: smpte.replace('e728', 'e700'), error: 'Invalid MIDI SMPTE division' },
  { name: 'a reserved SMPTE frame rate', hex: smpte.replace('e728', 'e628'), error: 'Invalid MIDI SMPTE division' },
  { name: 'an out-of-range SMPTE frame rate', hex: smpte.replace('e728', 'ff28'), error: 'Invalid MIDI SMPTE division' },
  { name: 'an unknown format', hex: running.replace('0600000001', '0600030001'), error: 'Invalid MIDI format or track count' },
])('rejects $name before export', ({ hex, error }) => {
  expect(() => midiFromHex(hex)).toThrow(new Error(error))
})

function buildTrackChunk(events: Array<{ delta: number; bytes: number[] }>): Uint8Array {
  const body: number[] = []
  for (const event of events) {
    let delta = event.delta
    const vlq = [delta & 0x7f]
    delta >>= 7
    while (delta > 0) {
      vlq.push((delta & 0x7f) | 0x80)
      delta >>= 7
    }
    for (let i = vlq.length - 1; i >= 0; i--) body.push(vlq[i])
    body.push(...event.bytes)
  }
  body.push(0x00, 0xff, 0x2f, 0x00)
  const chunk = new Uint8Array(8 + body.length)
  chunk.set([0x4d, 0x54, 0x72, 0x6b], 0)
  new DataView(chunk.buffer).setUint32(4, body.length)
  chunk.set(body, 8)
  return chunk
}

function buildMidiBytes(tracks: Uint8Array[], ppq = 480): Uint8Array {
  const header = new Uint8Array(14)
  header.set([0x4d, 0x54, 0x68, 0x64], 0)
  const view = new DataView(header.buffer)
  view.setUint32(4, 6)
  view.setUint16(8, tracks.length > 1 ? 1 : 0)
  view.setUint16(10, tracks.length)
  view.setUint16(12, ppq)
  const output = new Uint8Array(header.length + tracks.reduce((sum, track) => sum + track.length, 0))
  output.set(header, 0)
  let offset = header.length
  for (const track of tracks) {
    output.set(track, offset)
    offset += track.length
  }
  return output
}

test('preserves and remaps a large multi-channel arrangement across repeated exports', () => {
  const drumEvents: Array<{ delta: number; bytes: number[] }> = []
  const bassEvents: Array<{ delta: number; bytes: number[] }> = []
  const drumExpectedEvents: Array<{ delta: number; bytes: number[] }> = []

  for (let i = 0; i < 7000; i++) {
    const pitch = i % 20 === 0 ? 38 : 35 + (i % 20)
    const mapped = pitch === 38 ? 37 : pitch
    const delta = i === 0 ? 0 : 10
    drumEvents.push({ delta, bytes: [0x99, pitch, 100] }, { delta: 30, bytes: [0x89, pitch, 32] })
    drumExpectedEvents.push({ delta, bytes: [0x99, mapped, 100] }, { delta: 30, bytes: [0x89, mapped, 32] })
  }
  for (let i = 0; i < 3000; i++) {
    const pitch = i % 16 === 0 ? 38 : 36 + (i % 16)
    const delta = i === 0 ? 0 : 20
    bassEvents.push({ delta, bytes: [0x91, pitch, 90] }, { delta: 40, bytes: [0x81, pitch, 0] })
  }

  const input = buildMidiBytes([buildTrackChunk(drumEvents), buildTrackChunk(bassEvents)])
  const expected = buildMidiBytes([buildTrackChunk(drumExpectedEvents), buildTrackChunk(bassEvents)])
  const midi = new MidiFile(input)

  expect(midi.noteCount).toBe(10000)
  expect(midi.noteTrackCount).toBe(2)
  expect(midi.channels).toEqual([1, 9])
  expect(Buffer.from(midi.remap({})).equals(Buffer.from(input))).toBe(true)

  const first = midi.remap({ 38: 37 }, 9)
  const second = midi.remap({ 38: 37 }, 9)

  expect(Buffer.from(first).equals(Buffer.from(expected))).toBe(true)
  expect(Buffer.from(second).equals(Buffer.from(first))).toBe(true)
  expect(serializedPitches(first)).toHaveLength(20000)
})

test('preserves and remaps dense overlapping notes without losing events or channel isolation', () => {
  const drumEvents: Array<{ delta: number; bytes: number[] }> = []
  const drumExpectedEvents: Array<{ delta: number; bytes: number[] }> = []
  const bassEvents: Array<{ delta: number; bytes: number[] }> = []

  for (let i = 0; i < 5000; i++) {
    const pitch = i % 16 === 0 ? 38 : 35 + (i % 16)
    const mapped = pitch === 38 ? 37 : pitch
    const delta = i === 0 ? 0 : 1
    drumEvents.push({ delta, bytes: [0x99, pitch, 100] })
    drumExpectedEvents.push({ delta, bytes: [0x99, mapped, 100] })
  }
  for (let i = 0; i < 5000; i++) {
    const pitch = i % 16 === 0 ? 38 : 35 + (i % 16)
    const mapped = pitch === 38 ? 37 : pitch
    drumEvents.push({ delta: 1, bytes: [0x89, pitch, 40] })
    drumExpectedEvents.push({ delta: 1, bytes: [0x89, mapped, 40] })
  }
  for (let i = 0; i < 5000; i++) {
    const pitch = i % 16 === 0 ? 38 : 36 + (i % 16)
    bassEvents.push({ delta: i === 0 ? 0 : 1, bytes: [0x91, pitch, 80] })
  }
  for (let i = 0; i < 5000; i++) {
    const pitch = i % 16 === 0 ? 38 : 36 + (i % 16)
    bassEvents.push({ delta: 1, bytes: [0x81, pitch, 0] })
  }

  const input = buildMidiBytes([buildTrackChunk(drumEvents), buildTrackChunk(bassEvents)])
  const expected = buildMidiBytes([buildTrackChunk(drumExpectedEvents), buildTrackChunk(bassEvents)])
  const midi = new MidiFile(input)

  expect(midi.noteCount).toBe(10000)
  expect(Buffer.from(midi.remap({})).equals(Buffer.from(input))).toBe(true)

  const remapped = midi.remap({ 38: 37 }, 9)
  expect(Buffer.from(remapped).equals(Buffer.from(expected))).toBe(true)
  expect(Buffer.from(midi.remap({ 38: 37 }, 9)).equals(Buffer.from(remapped))).toBe(true)

  const reimported = new MidiFile(remapped)
  expect(reimported.noteCount).toBe(10000)
  expect(reimported.generateMapping(9)[38]).toBeUndefined()
  expect(reimported.generateMapping(9)[37]).toBe(37)
  expect(reimported.generateMapping(1)[38]).toBe(38)
})

test('handles all 128 distinct pitches across channels and independent file replacement', () => {
  const mapping: Mapping = { 0: 127, 127: 0, 38: 39, 39: 40, 40: 38 }
  const drumEvents: Array<{ delta: number; bytes: number[] }> = []
  const drumExpectedEvents: Array<{ delta: number; bytes: number[] }> = []
  const bassEvents: Array<{ delta: number; bytes: number[] }> = []

  for (let repeat = 0; repeat < 8; repeat++) {
    for (let pitch = 0; pitch < 128; pitch++) {
      const mapped = mapping[pitch] ?? pitch
      const delta = repeat === 0 && pitch === 0 ? 0 : 4
      drumEvents.push({ delta, bytes: [0x99, pitch, 100] }, { delta: 4, bytes: [0x89, pitch, 0] })
      drumExpectedEvents.push({ delta, bytes: [0x99, mapped, 100] }, { delta: 4, bytes: [0x89, mapped, 0] })
      bassEvents.push({ delta, bytes: [0x91, pitch, 80] }, { delta: 4, bytes: [0x81, pitch, 0] })
    }
  }

  const allPitches = buildMidiBytes([buildTrackChunk(drumEvents), buildTrackChunk(bassEvents)])
  const expectedAll = buildMidiBytes([buildTrackChunk(drumExpectedEvents), buildTrackChunk(bassEvents)])
  const firstFile = new MidiFile(allPitches)

  expect(Object.keys(firstFile.generateMapping(9))).toHaveLength(128)
  expect(Buffer.from(firstFile.remap(mapping, 9)).equals(Buffer.from(expectedAll))).toBe(true)

  // Sequential replacement with a different file remains completely independent.
  const replacement = midiFromHex(band)
  expect(replacement.noteCount).toBe(3)
  expect(replacement.channels).toEqual([1, 9])
  expect(Buffer.from(replacement.remap({})).toString('hex')).toBe(band)
})

test.each([
  { id: 'gm', expected: 'General MIDI' },
  { id: 'mm-ggd', expected: 'GGD Modern & Massive' },
  { id: 'okw-ar-ggd', expected: 'GGD One Kit Wonder: Aggressive Rock' },
  { id: 'unrecognized', expected: 'Unknown' },
])('resolves library display name for $id', ({ id, expected }) => {
  expect(getLibraryName(id)).toBe(expected)
})
