import path from 'node:path';
import { arquivoLocal, pastaLocal } from './io.mjs';

// A transação é um mutex entre processos da CLI no mesmo sistema de arquivos.
// O SQLite libera o lock ao encerrar o processo, inclusive numa interrupção.
export async function serializar(root, operacao) {
  await pastaLocal(root, '.engenharia', 0o700);
  const rel = '.engenharia/coordenacao.sqlite';
  await arquivoLocal(root, rel, { opcional: true });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(root, rel));
  try {
    db.exec('PRAGMA busy_timeout = 15000');
    try {
      db.exec('BEGIN IMMEDIATE');
    } catch (error) {
      if (error.errcode === 5 || /database is locked/u.test(error.message)) {
        throw new Error('Outra operação ainda está escrevendo neste trabalho. Reexecute após sua conclusão.', { cause: error });
      }
      throw error;
    }
    try {
      const resultado = await operacao();
      db.exec('COMMIT');
      return resultado;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* o fechamento também termina a transação */ }
      throw error;
    }
  } finally {
    db.close();
  }
}
