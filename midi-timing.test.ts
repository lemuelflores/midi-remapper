import { expect, test } from 'vitest'
import { MidiFile } from './midi'

test('keeps CC4 before a simultaneous hit and preserves the following track tail', () => {
  const header = '4d546864000000060000000101e04d54726b0000001c'
  const input = Buffer.from(header + '00b9047f0099266400a9265000d92200e90050208926008360ff2f00', 'hex')

  const output = new MidiFile(input).remap({ 38: 37 }, 9)

  expect(Buffer.from(output).toString('hex')).toBe(
    header + '00b9047f0099256400a9265000d92200e90050208925008360ff2f00',
  )
})

test('keeps note-first ties, release-before-retrigger order and separate track ends', () => {
  const header = '4d546864000000060001000301e0'
  const drumTrackHeader = '4d54726b00000018'
  // Channel 2 shares pitch 38 and ends at tick 512; the silent track ends at 278.
  const otherTracks = '4d54726b0000000d00912650208126208360ff2f00' +
    '4d54726b000000058216ff2f00'
  const input = Buffer.from(
    header + drumTrackHeader + '0099266400b9044020892620009926551089262100ff2f00' + otherTracks,
    'hex',
  )

  const output = new MidiFile(input).remap({ 38: 37 }, 9)

  expect(Buffer.from(output).toString('hex')).toBe(
    header + drumTrackHeader + '0099256400b9044020892520009925551089252100ff2f00' + otherTracks,
  )
})
