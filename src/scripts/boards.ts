import { loadConfig, requireTrello } from '../config.ts';
import { loadDotEnv } from '../env.ts';
import { log } from '../log.ts';
import { createTrelloClient } from '../trello/client.ts';

/** Token'ın erişebildiği açık panoları ve TRELLO_BOARD_IDS için kodlarını listeler. */
loadDotEnv();

try {
  const { key, token } = requireTrello(loadConfig());
  const boards = await createTrelloClient({ key, token }).myBoards();
  if (!boards.length) {
    console.log('Bu token ile erişilebilen açık pano yok.');
  } else {
    console.log('Kod        Pano');
    for (const b of boards) console.log(`${(b.shortLink ?? b.id).padEnd(10)} ${b.name}`);
    console.log('\nRaporlamak istediğiniz panoların kodlarını .env dosyasındaki TRELLO_BOARD_IDS satırına virgülle yazın.');
  }
} catch (err) {
  log.error('Panolar listelenemedi', err);
  process.exitCode = 1;
}
