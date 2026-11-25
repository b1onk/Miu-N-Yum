// Mã VietQR (chuẩn EMVCo / NAPAS). Tạo ngay trên máy, không gửi số tài khoản ra dịch vụ ngoài.
export const BANKS: [bin: string, name: string][] = [
  ['970436', 'Vietcombank'], ['970418', 'BIDV'], ['970415', 'VietinBank'], ['970405', 'Agribank'], ['970422', 'MB Bank'],
  ['970407', 'Techcombank'], ['970416', 'ACB'], ['970432', 'VPBank'], ['970423', 'TPBank'], ['970403', 'Sacombank'],
  ['970437', 'HDBank'], ['970441', 'VIB'], ['970443', 'SHB'], ['970448', 'OCB'], ['970426', 'MSB'], ['970440', 'SeABank'],
  ['970431', 'Eximbank'], ['970449', 'LPBank'], ['970428', 'Nam A Bank'], ['970425', 'ABBANK'], ['970409', 'Bac A Bank'],
  ['970412', 'PVcomBank'], ['970452', 'KienlongBank'], ['970427', 'VietABank'], ['970419', 'NCB'],
];
export interface BankInfo { bin: string; account: string; holder: string }
export const bankName = (bin: string) => BANKS.find((b) => b[0] === bin)?.[1] ?? bin;

const tlv = (id: string, value: string) => id + String(value.length).padStart(2, '0') + value;

export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function vietQr(bank: BankInfo, amount: number, content: string): string {
  const body = tlv('00', '01') + tlv('01', '12')
    + tlv('38', tlv('00', 'A000000727') + tlv('01', tlv('00', bank.bin) + tlv('01', bank.account)) + tlv('02', 'QRIBFTTA'))
    + tlv('53', '704') + tlv('54', String(Math.round(amount))) + tlv('58', 'VN') + tlv('62', tlv('08', content)) + '6304';
  return body + crc16(body);
}
