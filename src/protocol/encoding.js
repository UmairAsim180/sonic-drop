// Converts text into a string of 0s and 1s
export function textToBinary(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";

  for (const byte of bytes) {
    binary += byte.toString(2).padStart(8, "0");
  }

  return binary;
}

// Converts a string of 0s and 1s back into text
export function binaryToText(binary) {
  if (typeof binary !== "string" || !/^[01]*$/.test(binary)) {
    throw new TypeError("Binary input must contain only 0s and 1s");
  }
  if (binary.length % 8 !== 0) {
    throw new Error("Binary length must be a multiple of 8");
  }

  const bytes = new Uint8Array(binary.length / 8);

  for (let i = 0; i < bytes.length; i++) {
    const eightBits = binary.slice(i * 8, i * 8 + 8);
    bytes[i] = parseInt(eightBits, 2);
  }

  return new TextDecoder().decode(bytes);
}