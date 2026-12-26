export interface CommentRef {
  id: number;
  parentId?: number | null;
}

/**
 * Collects a comment and all of its descendants from a flat list of comments
 * scoped to a single post, in breadth-first order (root first). The comments
 * table has no foreign keys, so the caller deletes the descendants before the
 * root. Comments whose parent is outside the list are not part of the subtree.
 */
export const collectSubtreeIds = (
  rootId: number,
  comments: readonly CommentRef[],
): number[] => {
  const childrenByParent = new Map<number, number[]>();
  for (const comment of comments) {
    if (comment.parentId == null) {
      continue;
    }
    const siblings = childrenByParent.get(comment.parentId);
    if (siblings) {
      siblings.push(comment.id);
    } else {
      childrenByParent.set(comment.parentId, [comment.id]);
    }
  }

  const ids = [rootId];
  for (let index = 0; index < ids.length; index += 1) {
    const children = childrenByParent.get(ids[index]) ?? [];
    ids.push(...children);
  }

  return ids;
};