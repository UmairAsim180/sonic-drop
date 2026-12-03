export const CRC_POLY: number;
export const CRC_INIT: number;
export function calculateCRC(binary: string): string;
export function addCRC(binary: string): string;
export function checkCRC(binaryWithCRC: string): boolean;
export function removeCRC(binaryWithCRC: string): string;
