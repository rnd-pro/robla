// The editor page's transport to its command endpoint. The page acts as a person; its agent tools act as an agent.
// A write carries the revision of the workspace the page shows (`if-match`), so a change on disk in between is
// refused; the revision moves with each person's workspace read and each accepted write. Writes leave the page one
// at a time, each with the revision the one before it left, so a person's click and an agent's tool call made
// together are serialized instead of refusing each other. A workspace read that was sent before a write was accepted
// may answer after it with the older revision, so it moves the revision only when no write was accepted meanwhile.

/**
 * @typedef {'person' | 'agent'} Actor
 */

/**
 * @param {string} [base] where the workspace's routes start (`/w/<id>/`)
 */
export function createEditorClient(base = '/') {
  let revision = null;
  let writing = Promise.resolve();
  let accepted = 0;

  /**
   * @param {string} name
   * @param {Record<string, unknown>} input
   * @param {Actor} actor
   * @param {boolean} write
   */
  let send = async (name, input, actor, write) => {
    let acceptedBefore = accepted;
    let response = await fetch(`${base}api/${name}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-robla-actor': actor,
        ...(revision ? { 'if-match': revision } : {}),
      },
      body: JSON.stringify(input),
    });
    let body = await response.json();
    if (!response.ok) throw new Error(body.error ?? `${name} failed`);
    if (write) {
      revision = body.revision;
      accepted += 1;
    } else if (name === 'workspace.get' && actor === 'person' && accepted === acceptedBefore) {
      revision = body.revision;
    }
    return body.result;
  };

  /**
   * Run a production command on the editor server; the server adds the character folder and who acts.
   *
   * @param {string} name
   * @param {Record<string, unknown>} [input]
   * @param {{ actor?: Actor, write?: boolean }} [options]
   */
  let call = (name, input = {}, { actor = 'person', write = false } = {}) => {
    if (!write) return send(name, input, actor, false);
    let result = writing.then(() => send(name, input, actor, true));
    writing = result.catch(() => {});
    return result;
  };

  return {
    call,
    get revision() {
      return revision;
    },
  };
}
