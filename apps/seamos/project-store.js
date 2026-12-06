// Read the library from an index so listing projects never loads their layout blobs.
let connection;
function database() {
  if (!connection)
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open("seamos-projects", 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore("projects", { keyPath: "id" });
        store.createIndex("library", ["updated", "name"]);
        store.createIndex("name", "name", { unique: true });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          connection = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      connection = null;
      throw error;
    });
  return connection;
}
async function transaction(mode, action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("projects", mode);
    let result, failure;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || tx.error || new Error("Project storage is unavailable."));
    action(
      tx.objectStore("projects"),
      (value) => {
        result = value;
      },
      (error) => {
        failure = error;
        tx.abort();
      }
    );
  });
}
export function listProjects() {
  return transaction("readonly", (store, done) => {
    const list = [];
    const read = store.index("library").openKeyCursor(null, "prev");
    read.onsuccess = () => {
      const cursor = read.result;
      if (!cursor) return done(list);
      const [updated, name] = cursor.key;
      list.push({ id: cursor.primaryKey, name, updated });
      cursor.continue();
    };
  });
}
export function readProject(id) {
  return transaction("readonly", (store, done) => {
    const read = store.get(id);
    read.onsuccess = () => done(read.result);
  });
}
export function writeProject(project, previousRevision) {
  return transaction("readwrite", (store, done, fail) => {
    const read = store.get(project.id);
    read.onsuccess = () => {
      if (read.result?.revision !== previousRevision)
        return fail(new Error("This project changed in another tab. Reopen it or save with a new name."));
      store.put(project);
    };
  });
}
export function deleteProject(id, updated) {
  return transaction("readwrite", (store, done, fail) => {
    const read = store.get(id);
    read.onsuccess = () => {
      if (read.result && read.result.updated !== updated)
        return fail(new Error("This project changed in another tab. Reopen Projects and try again."));
      store.delete(id);
    };
  });
}
