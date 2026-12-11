// Creates sample/Sample Draft.xlsx laid out like the director's file, to try the app without real data.
// Run: node sample/make-sample.mjs
import ExcelJS from 'exceljs';

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Sheet1');
const black = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000000' } };
const thin = { style: 'thin' };
const border = { top: thin, bottom: thin, left: thin, right: thin };

ws.mergeCells('B2:P3');
const title = ws.getCell('B2');
title.value = 'Supervisor Draft - Sunday 9/6 - Friday 9/11';
title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00FFFF' } };
title.font = { bold: true, size: 16 };
title.alignment = { horizontal: 'center', vertical: 'middle' };

const days = [
  ['Sunday', 4, 2], ['Monday', 4, 7], ['Tuesday', 4, 12],
  ['Wednesday', 21, 2], ['Thursday', 21, 7], ['Friday', 21, 12],
];
const shifts = {
  Sunday: [['Flag Football', 'Field 1', '6:30 - 10:00'], ['Soccer', 'Field 2', '6:00- 8:30'], ['Basketball', 'Gym', '6:15 - 8:45'], ['Basketball', 'Gym', '8:45 - 11:00']],
  Monday: [['Flag Football', 'Field 1', '6:30 - 10:00'], ['Volleyball', 'Rec Center', '7:00 - 9:00'], ['Soccer', 'Field 3', '6:00 -8:30']],
  Tuesday: [['Basketball', 'Gym', '6:15 - 8:45'], ['Flag Football', 'Field 1', '6:30 - 10:00']],
  Wednesday: [['Soccer', 'Field 2', '6:00 - 8:30'], ['Volleyball', 'Rec Center', '7:00 - 9:30'], ['Flag Football', 'Field 1', '6:30 - 10:00']],
  Thursday: [['Basketball', 'Gym', '6:15 - 8:45'], ['Flag Football', 'Field 1', '6:30-10:00']],
  Friday: [],
};
let n = 1;
for (const [day, hr, col] of days) {
  ['', 'Sport', 'Facility', 'Time', 'Sup'].forEach((h, i) => {
    const c = ws.getCell(hr, col + i);
    c.value = i === 0 ? day : h;
    c.font = { bold: true };
    c.border = border;
  });
  const list = shifts[day];
  for (let r = 0; r < 8; r++) {
    for (let i = 0; i < 5; i++) {
      const c = ws.getCell(hr + 1 + r, col + i);
      c.border = border;
      if (r < list.length) c.value = i === 0 ? n : i === 4 ? null : list[r][i - 1];
      else c.fill = black;
    }
    if (r < list.length) n++;
  }
}
ws.getCell('R2').value = 'Picking Order';
ws.getCell('R2').font = { bold: true };
const returners = ['Cedrick', 'Maya Lopez', 'Jordan', 'Alex', 'Tasha'];
const newKids = ['Priya', 'Sam', 'Devon', 'Lena'];
returners.forEach((name, i) => (ws.getCell(3 + i, 18).value = name));
const nk = 3 + returners.length;
ws.getCell(nk, 18).value = 'New Kids';
ws.getCell(nk, 18).font = { bold: true };
newKids.forEach((name, i) => (ws.getCell(nk + 1 + i, 18).value = name));
for (const c of [2, 3, 4, 5, 6]) ws.getColumn(c).width = c === 2 ? 10 : 15;
ws.getColumn(18).width = 16;

await wb.xlsx.writeFile(new URL('./Sample Draft - Sunday 9-6 - Friday 9-11.xlsx', import.meta.url));
console.log('Wrote sample/Sample Draft - Sunday 9-6 - Friday 9-11.xlsx');
