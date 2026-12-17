import type { Mapping } from './utils'

const HEADER_CHUNK = 0x4d546864 // MThd
const TRACK_CHUNK = 0x4d54726b // MTrk

interface PitchLocation {
  offset: number
  channel: number
}

class TrackReader {
  constructor(
    private readonly bytes: Uint8Array,
    public offset: number,
    private readonly end: number,
  ) {}

  skip(length: number) {
    if (length > this.end - this.offset) {
      throw new Error('MIDI event extends past the end of its track')
    }
    this.offset += length
  }

  byte() {
    const offset = this.offset
    this.skip(1)
    return this.bytes[offset]
  }

  dataByte() {
    const value = this.byte()
    if (value >= 0x80) throw new Error('Invalid MIDI event data byte')
    return value
  }

  variableLength() {
    let value = 0
    for (let index = 0; index < 4; index++) {
      const byte = this.byte()
      value = value * 128 + (byte & 0x7f)
      if (byte < 0x80) return value
    }
    throw new Error('MIDI variable-length quantity exceeds four bytes')
  }
}

function indexTrack(bytes: Uint8Array, start: number, end: number, pitches: PitchLocation[]) {
  const reader = new TrackReader(bytes, start, end)
  let runningStatus = 0
  let noteCount = 0

  while (reader.offset < end) {
    reader.variableLength() // Delta time stays in the source.
    const explicitStatus = bytes[reader.offset] >= 0x80
    const status = explicitStatus ? reader.byte() : runningStatus
    if (!status) throw new Error('MIDI event has no running status')

    if (status >= 0xf0) {
      runningStatus = 0
      if (status !== 0xff && status !== 0xf0 && status !== 0xf7) {
        throw new Error('Invalid system event in MIDI track')
      }
      const metaType = status === 0xff ? reader.dataByte() : undefined
      const length = reader.variableLength()
      reader.skip(length)
      if (metaType === 0x2f) {
        if (length !== 0 || reader.offset !== end) {
          throw new Error('Invalid MIDI end-of-track event')
        }
        return noteCount
      }
      continue
    }

    runningStatus = status
    const type = status >> 4
    const offset = reader.offset
    reader.dataByte()
    if (type === 0xc || type === 0xd) continue
    const second = reader.dataByte()
    if (type === 0x8 || type === 0x9) {
      pitches.push({ offset, channel: status & 0xf })
      if (type === 0x9 && second !== 0) noteCount++
    }
  }

  throw new Error('Missing MIDI end-of-track event')
}

function validateDivision(view: DataView) {
  const division = view.getUint16(12)
  if (division === 0) throw new Error('Invalid MIDI PPQ division')
  if ((division & 0x8000) === 0) return

  const frameRateCode = view.getInt8(12)
  const ticksPerFrame = view.getUint8(13)
  if (![-24, -25, -29, -30].includes(frameRateCode) || ticksPerFrame === 0) {
    throw new Error('Invalid MIDI SMPTE division')
  }
}

export class MidiFile {
  readonly #source: Uint8Array<ArrayBuffer>
  readonly #pitches: PitchLocation[] = []
  readonly channels: readonly number[]
  readonly noteCount: number
  readonly noteTrackCount: number

  constructor(input: Uint8Array) {
    const bytes = new Uint8Array(input)
    const view = new DataView(bytes.buffer)
    if (bytes.length < 14 || view.getUint32(0) !== HEADER_CHUNK) {
      throw new Error('Missing MIDI header')
    }
    const headerLength = view.getUint32(4)
    let offset = 8 + headerLength
    if (headerLength < 6 || offset > bytes.length) throw new Error('Invalid MIDI header length')

    const format = view.getUint16(8)
    const declaredTracks = view.getUint16(10)
    if (format > 2 || declaredTracks === 0 || (format === 0 && declaredTracks !== 1)) {
      throw new Error('Invalid MIDI format or track count')
    }
    validateDivision(view)

    let trackCount = 0
    let noteCount = 0
    let noteTrackCount = 0
    while (offset < bytes.length) {
      if (bytes.length - offset < 8) throw new Error('Truncated MIDI chunk header')
      const type = view.getUint32(offset)
      const length = view.getUint32(offset + 4)
      const start = offset + 8
      offset = start + length
      if (offset > bytes.length) throw new Error('Truncated MIDI chunk')
      if (type !== TRACK_CHUNK) continue

      const notes = indexTrack(bytes, start, offset, this.#pitches)
      trackCount++
      noteCount += notes
      if (notes > 0) noteTrackCount++
    }
    if (trackCount !== declaredTracks) throw new Error('MIDI track count does not match its header')

    this.#source = bytes
    this.noteCount = noteCount
    this.noteTrackCount = noteTrackCount
    const channels = new Set<number>()
    for (const pitch of this.#pitches) channels.add(pitch.channel)
    this.channels = [...channels].sort((a, b) => a - b)
  }

  generateMapping(channel = -1): Mapping {
    const mapping: Mapping = {}
    for (const pitch of this.#pitches) {
      if (channel !== -1 && pitch.channel !== channel) continue
      const original = this.#source[pitch.offset]
      mapping[original] = original
    }
    return mapping
  }

  remap(mapping: Mapping, channel = -1): Uint8Array<ArrayBuffer> {
    const output = this.#source.slice()
    for (const pitch of this.#pitches) {
      if (channel !== -1 && pitch.channel !== channel) continue
      const original = this.#source[pitch.offset]
      const target = Object.hasOwn(mapping, original) ? mapping[original] : undefined
      if (target === undefined) continue
      if (!Number.isInteger(target) || target < 0 || target > 127) {
        throw new Error(`Invalid MIDI pitch ${target} for note ${original}`)
      }
      output[pitch.offset] = target
    }
    return output
  }
}
