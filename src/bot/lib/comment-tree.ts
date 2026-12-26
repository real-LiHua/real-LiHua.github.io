export interface CommentRef {
  id: number;
  parentId?: number | null;
}

/**
 * Collects a comment and all of its descendants from a flat list of comments
 * scoped to a single post, in breadth-first order (root first). The comments
 * table has no foreign keys, so the caller deletes the descendants before the
 * root. Comments whose parent is outside the list are not part of the subtree.
 *
 * @param {number} rootId - Id of the comment to start from.
 * @param {readonly CommentRef[]} comments - Flat comments scoped to a single post.
 * @returns {number[]} The root id followed by its descendants in breadth-first order.
 */
export const collectSubtreeIds = (rootId: number, comments: readonly CommentRef[]): number[] => {
  const childrenByParent = new Map<number, number[]>();
  for (const comment of comments) {
    const { parentId } = comment;
    if (parentId !== null && parentId !== undefined) {
      const siblings = childrenByParent.get(parentId);
      if (siblings) {
        siblings.push(comment.id);
      } else {
        childrenByParent.set(parentId, [comment.id]);
      }
    }
  }

  const ids = [rootId];
  let index = 0;
  while (index < ids.length) {
    const children = childrenByParent.get(ids[index]) ?? [];
    ids.push(...children);
    index += 1;
  }

  return ids;
};
