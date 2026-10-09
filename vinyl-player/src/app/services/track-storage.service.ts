import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class TrackStorageService {
  private database: Promise<IDBDatabase> | null = null;
  private writes: Promise<void> = Promise.resolve();

  private open(): Promise<IDBDatabase> {
    return (this.database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('vinyl-way-tracks', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('tracks');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        this.database = null;
        reject(request.error);
      };
    }));
  }

  async read(): Promise<File | null> {
    try {
      const database = await this.open();
      return await new Promise((resolve, reject) => {
        const request = database.transaction('tracks').objectStore('tracks').get('last');
        request.onsuccess = () => resolve(request.result instanceof File ? request.result : null);
        request.onerror = () => reject(request.error);
      });
    } catch {
      return null;
    }
  }

  save(file: File | null): void {
    this.writes = this.writes
      .then(async () => {
        const database = await this.open();
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction('tracks', 'readwrite');
          transaction.objectStore('tracks').put(file, 'last');
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
        });
      })
      .catch(() => {
        /* Loading remains available when storage is unavailable. */
      });
  }
}
