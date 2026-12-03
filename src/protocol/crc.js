export const CRC_POLY = 0x1021;
export const CRC_INIT = 0xffff;

function isBinaryString(binary) {
  return typeof binary === "string" && /^[01]*$/.test(binary);
}

function assertValidBinary(binary) {
  if (!isBinaryString(binary)) {
    throw new TypeError("Binary input must contain only 0s and 1s");
  }
  if (binary.length % 8 !== 0) {
    throw new RangeError("Binary length must be a multiple of 8");
  }
}

// Turns a string of 0s and 1s into a list of numbers (8 bits each)
function bitsToBytes(binary) {
  const bytes = [];
  for (let i = 0; i < binary.length; i += 8) {
    bytes.push(parseInt(binary.slice(i, i + 8), 2));
  }
  return bytes;
}

// Calculates CRC-16/CCITT-FALSE and returns it as 16 bits, most-significant bit first.
export function calculateCRC(binary) {
  assertValidBinary(binary);

  let crc = CRC_INIT;

  for (const byte of bitsToBytes(binary)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      if (crc & 0x8000) {
        crc = ((crc << 1) ^ CRC_POLY) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }

  return crc.toString(2).padStart(16, "0");
}

// Sender: attaches the CRC to the end of the message bits
export function addCRC(binary) {
  return binary + calculateCRC(binary);
}

// Receiver: returns true if the message is intact
export function checkCRC(binaryWithCRC) {
  if (
    !isBinaryString(binaryWithCRC) ||
    binaryWithCRC.length < 16 ||
    binaryWithCRC.length % 8 !== 0
  ) {
    return false;
  }

  const data = binaryWithCRC.slice(0, -16);
  const receivedCRC = binaryWithCRC.slice(-16);
  return calculateCRC(data) === receivedCRC;
}

// Receiver: removes the CRC and gives back just the message bits
export function removeCRC(binaryWithCRC) {
  assertValidBinary(binaryWithCRC);
  if (binaryWithCRC.length < 16) {
    throw new RangeError("Binary input must include a 16-bit CRC");
  }
  return binaryWithCRC.slice(0, -16);
}
