// Turns a string of 0s and 1s into a list of numbers (8 bits each)
function bitsToBytes(binary) {
  const bytes = [];
  for (let i = 0; i < binary.length; i += 8) {
    bytes.push(parseInt(binary.slice(i, i + 8), 2));
  }
  return bytes;
}

// Calculates an 8-bit CRC and returns it as 8 bits like "11110100"
export function calculateCRC(binary) {
  let crc = 0;

  for (const byte of bitsToBytes(binary)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      if (crc & 0x80) {
        crc = ((crc << 1) ^ 0x07) & 0xff;
      } else {
        crc = (crc << 1) & 0xff;
      }
    }
  }

  return crc.toString(2).padStart(8, "0");
}

// Sender: attaches the CRC to the end of the message bits
export function addCRC(binary) {
  return binary + calculateCRC(binary);
}

// Receiver: returns true if the message is intact
export function checkCRC(binaryWithCRC) {
  if (binaryWithCRC.length < 16 || binaryWithCRC.length % 8 !== 0) {
    return false;
  }
  const data = binaryWithCRC.slice(0, -8);
  const receivedCRC = binaryWithCRC.slice(-8);
  return calculateCRC(data) === receivedCRC;
}

// Receiver: removes the CRC and gives back just the message bits
export function removeCRC(binaryWithCRC) {
  return binaryWithCRC.slice(0, -8);
}