export class File { constructor(uri) { this.uri = String(uri); this.size = 1; } static async downloadFileAsync() { return new File('x'); } }
export const Paths = { cache: 'cache', document: 'document' };
export class Directory { constructor(uri) { this.uri = uri; } }
