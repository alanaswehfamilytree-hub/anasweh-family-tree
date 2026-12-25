// Minimal GitHub API client for the admin page. The token lives in this object and in sessionStorage only.

export const REPO = { owner: 'alanaswehfamilytree-hub', name: 'anasweh-family-tree', branch: 'main' };
const DATA_PATH = 'data/family.json';

export class ConflictError extends Error {}

export function encodeBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const decodeText = (base64) => new TextDecoder().decode(Uint8Array.from(atob(base64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

export class GitHub {
  constructor(token) {
    this.token = token;
    this.base = `https://api.github.com/repos/${REPO.owner}/${REPO.name}`;
  }

  async call(path, method = 'GET', body = undefined) {
    let response;
    try {
      response = await fetch(this.base + path, {
        method,
        cache: 'no-store',
        headers: {
          authorization: `Bearer ${this.token}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
        },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw new Error('تعذّر الاتصال بـ GitHub. تحقّق من الإنترنت.');
    }
    if (response.ok) return response.json();
    if (response.status === 401) throw new Error('الـ Token غير صحيح أو انتهت صلاحيته.');
    if (response.status === 403) throw new Error('الـ Token لا يملك صلاحية الحفظ (Contents: Read and write)، أو تجاوزت حد الطلبات.');
    if (response.status === 404) throw new Error('لا يمكن الوصول إلى الـ repo بهذا الـ Token.');
    const error = new Error(`خطأ من GitHub (${response.status}).`);
    error.status = response.status;
    throw error;
  }

  // Reads the head commit and the data file at exactly that commit.
  async load() {
    const ref = await this.call(`/git/ref/heads/${REPO.branch}`);
    const head = ref.object.sha;
    const file = await this.call(`/contents/${DATA_PATH}?ref=${head}`);
    // Files above 1 MB come without content and are read as a blob instead.
    const content = file.content || (await this.call(`/git/blobs/${file.sha}`)).content;
    return { head, blob: file.sha, data: JSON.parse(decodeText(content)) };
  }

  // Publishes the data file and photo changes as ONE commit. Throws ConflictError, without
  // writing anything, when the data file changed since it was loaded.
  async publish({ text, baseBlob, photos, message }) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const ref = await this.call(`/git/ref/heads/${REPO.branch}`);
      const head = ref.object.sha;
      const file = await this.call(`/contents/${DATA_PATH}?ref=${head}`);
      if (file.sha !== baseBlob) throw new ConflictError('conflict');
      const commit = await this.call(`/git/commits/${head}`);
      const entry = (path, sha) => ({ path, mode: '100644', type: 'blob', sha });
      const dataBlob = await this.call('/git/blobs', 'POST', { content: encodeBase64(new TextEncoder().encode(text)), encoding: 'base64' });
      const tree = [entry(DATA_PATH, dataBlob.sha)];
      for (const [path, bytes] of photos) {
        if (bytes === null) tree.push(entry(path, null));
        else tree.push(entry(path, (await this.call('/git/blobs', 'POST', { content: encodeBase64(bytes), encoding: 'base64' })).sha));
      }
      const newTree = await this.call('/git/trees', 'POST', { base_tree: commit.tree.sha, tree });
      const newCommit = await this.call('/git/commits', 'POST', { message, tree: newTree.sha, parents: [head] });
      try {
        await this.call(`/git/refs/heads/${REPO.branch}`, 'PATCH', { sha: newCommit.sha, force: false });
        return { head: newCommit.sha, blob: dataBlob.sha };
      } catch (error) {
        // Someone pushed in between: check again whether the data file itself changed.
        if (error.status !== 422 && error.status !== 409) throw error;
      }
    }
    throw new ConflictError('conflict');
  }
}
