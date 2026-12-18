import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import type { CatalogProduct, ReportVendingPrefs } from '../types/app.ts';
import {
  parseCatalogDelimitedText,
  parseCatalogImportMatrix,
  parseCatalogSpreadsheetFile,
  resolveExcelSubCategory,
} from './productCatalogLogic.ts';

const EMPTY_PREFS: ReportVendingPrefs = {
  productOverrides: {},
  keywordRules: [],
  monthlyExpenses: {},
  capexItems: [],
};

const EXISTING_PRODUCTS: CatalogProduct[] = [
  {
    id: 1,
    name: 'Nescafe Original',
    sizeLabel: '240ml',
    brand: 'Nestle',
    categoryGroup: 'Drink',
    subCategory: 'Coffee & Tea',
    defaultPack: 24,
    barcode: '9556001234567',
    supplierAliases: ['NES ORI CAN 240ML'],
    vendingAliases: ['Nescafe Ori'],
    active: true,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

test('parseCatalogDelimitedText parses quoted CSV and aliases cleanly', () => {
  const csv = [
    'Product Name,Size / Weight,Brand,Sub-Category,Default Pack,Barcode,Supplier Aliases,Vending Aliases,Status',
    '"100Plus Regular","325ml","F&N","Isotonic & Energy",24,9556156001111,"100 PLUS CAN 325ML, 100PLUS 325","100Plus",Active',
    '"Spritzer Mineral Water","600ml","Spritzer","Water & Juices",24,,"SPRITZER 600ML","Spritzer 600",Archived',
  ].join('\n');

  const matrix = parseCatalogDelimitedText(csv);
  assert.equal(matrix.length, 3);
  const parsed = parseCatalogImportMatrix(matrix, EXISTING_PRODUCTS, EMPTY_PREFS, 'catalog.csv');
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].name, '100Plus Regular');
  assert.equal(parsed.rows[0].sizeLabel, '325ml');
  assert.equal(parsed.rows[0].brand, 'F&N');
  assert.equal(parsed.rows[0].categoryGroup, 'Drink');
  assert.equal(parsed.rows[0].subCategory, 'Isotonic & Energy');
  assert.equal(parsed.rows[0].defaultPack, 24);
  assert.deepEqual(parsed.rows[0].supplierAliases, ['100 PLUS CAN 325ML', '100PLUS 325']);
  assert.equal(parsed.rows[0].active, true);
  assert.equal(parsed.rows[1].active, false);
});

test('parseCatalogImportMatrix matches existing catalog items and deduplicates duplicate spreadsheet rows', () => {
  const matrix = [
    ['Product Name', 'Size / Weight', 'Brand', 'Default Pack', 'Barcode', 'Supplier Aliases'],
    ['Nescafe Original', '240ml', 'Nestle', '24', '9556001234567', 'NESCAFE ORI 240'],
    ['Nescafe Original', '240ml', 'Nestle', '24', '', 'NESCAFE CAN'],
    ['Milo Tin 240ml', '', 'Nestle', '24', '', ''],
  ];

  const res = parseCatalogImportMatrix(matrix, EXISTING_PRODUCTS, EMPTY_PREFS, 'Master Products');
  assert.equal(res.rows.length, 2);
  assert.equal(res.rows[0].alreadyRegistered, true);
  assert.equal(res.rows[0].matchedExistingId, 1);
  assert.deepEqual(res.rows[0].supplierAliases, ['NESCAFE ORI 240', 'NESCAFE CAN']);

  // Auto-extracted size when Size column is empty
  assert.equal(res.rows[1].alreadyRegistered, false);
  assert.equal(res.rows[1].sizeLabel, '240ml');
});

test('resolveExcelSubCategory matches explicit subcategories and auto-classifies fallback names', () => {
  assert.deepEqual(
    resolveExcelSubCategory('coffee & tea', '', 'Generic', EMPTY_PREFS),
    { categoryGroup: 'Drink', subCategory: 'Coffee & Tea' },
  );

  const autoDrink = resolveExcelSubCategory('', '', 'Coca-Cola Rasa Asli 320ml', EMPTY_PREFS);
  assert.equal(autoDrink.categoryGroup, 'Drink');
  assert.equal(autoDrink.subCategory, 'Carbonated Soft Drinks');
});

test('ExcelJS workbook round-trip reads full 12-column Master Products export with richText aliases', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Master Products');
  ws.addRow([
    'ID',
    'Product Name',
    'Size / Weight',
    'Brand',
    'Category Group',
    'Sub-Category',
    'Default Pack',
    'Barcode',
    'Status',
    'Supplier Aliases',
    'Vending Aliases',
    'Notes',
  ]);
  ws.addRow([
    2,
    '7days Kroisan Coklat',
    '60g',
    '7DAYS',
    'Food & Snacks',
    'Bakery & Bread',
    4,
    '3164',
    'Active',
    {
      richText: [
        { text: '7DAYS KROISAN COKLAT 4*60G,\n' },
        { text: '7DAYS KROISAN COKLAT' },
      ],
    },
    '7 Days Croissant, 7days Croissant Chocolate',
    '7DAYS KROISAN COKLAT',
  ]);
  ws.addRow([
    3,
    '7days Kroisan Vanila',
    '60g',
    '7DAYS',
    'Food & Snacks',
    'Bakery & Bread',
    4,
    '1509',
    'Active',
    '7DAYS KROISAN VANILA',
    '',
    '7DAYS KROISAN VANILA',
  ]);
  ws.addRow([
    1,
    '100 Plus Can',
    'Standard',
    'F&N',
    'Drink',
    'Isotonic & Energy',
    24,
    '9556570105139',
    'Active',
    '100 PLUS CAN',
    '100 Plus',
    '100 PLUS',
  ]);
  const buf = await wb.xlsx.writeBuffer();
  const u8 = new Uint8Array(buf as ArrayBuffer);
  const fakeFile = {
    name: 'Master-Products.xlsx',
    arrayBuffer: async () => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength),
    text: async () => '',
  } as unknown as File;

  const parsed = await parseCatalogSpreadsheetFile(fakeFile, EXISTING_PRODUCTS, EMPTY_PREFS);
  assert.deepEqual(parsed.matchedColumns, [
    'ID',
    'Product Name',
    'Size / Weight',
    'Brand',
    'Category Group',
    'Sub-Category',
    'Default Pack',
    'Barcode',
    'Status',
    'Supplier Aliases',
    'Vending Aliases',
    'Notes',
  ]);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0].excelId, 2);
  assert.equal(parsed.rows[0].name, '7days Kroisan Coklat');
  assert.equal(parsed.rows[0].categoryGroup, 'Food & Snacks');
  assert.equal(parsed.rows[0].subCategory, 'Bakery & Bread');
  assert.equal(parsed.rows[0].defaultPack, 4);
  assert.deepEqual(parsed.rows[0].supplierAliases, [
    '7DAYS KROISAN COKLAT 4*60G',
    '7DAYS KROISAN COKLAT',
  ]);
  assert.deepEqual(parsed.rows[0].vendingAliases, [
    '7 Days Croissant',
    '7days Croissant Chocolate',
  ]);
  assert.equal(parsed.rows[0].notes, '7DAYS KROISAN COKLAT');
  assert.equal(parsed.rows[2].excelId, 1);
  assert.equal(parsed.rows[2].barcode, '9556570105139');
});
