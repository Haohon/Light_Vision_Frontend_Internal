import { generateNightOperationDaily } from './src/services/nightOperationDailyService.js';
import sequelize from './src/config/db.js';

async function backfill() {
  const dates = [
    '2026-07-12',
    '2026-07-11',
    '2026-07-10',
    '2026-07-09',
    '2026-07-08',
    '2026-07-07',
    '2026-07-06',
    '2026-07-05',
    '2026-07-04',
    '2026-07-03',
    '2026-07-02',
    '2026-07-01',
    '2026-06-30',
    '2026-06-29',
  ];
  for (const operationDate of dates) {
    console.log(`Generating for ${operationDate}...`);
    try {
      const result = await generateNightOperationDaily({ operationDate });
      console.log(`Result for ${operationDate}: ${result.total_upserted} upserted`);
    } catch (e) {
      console.error(`Error for ${operationDate}:`, e.message);
    }
  }
}

backfill().then(() => {
  console.log('Backfill complete!');
  process.exit(0);
}).catch(err => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
