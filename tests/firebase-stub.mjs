// In-memory test double: never connects to Firebase or sends real data.
export const ref = (db, path) => ({ db, path });
export const push = ({ db, path }) => ({ db, path: path + '/' + (++db.next) });
export async function set({ db, path }, data) {
  if (db.fail) throw new Error('Simulated database failure');
  db.records.set(path, structuredClone(data));
}
