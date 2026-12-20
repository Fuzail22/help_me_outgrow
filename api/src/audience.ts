import type { Ctx } from './context.js';
import type { TopicAudience, TopicScope } from './store/schema.js';

/**
 * G11: topic audiences. A curated topic is shown to everyone (no audience document, or mode `public`), or only to the
 * members of the listed groups and the listed people (`restricted`). This app decides; the platform's `visibility`
 * keeps its meaning (private = not ready, shown to nobody) and is never changed here.
 */
export async function audienceCheck(ctx: Ctx, userId: string): Promise<(topicId: string) => boolean> {
  const [audiences, memberships] = await Promise.all([
    ctx.store.topicAudiences.find({ mode: 'restricted' }),
    ctx.store.groupMembers.find({ userId }),
  ]);
  const restricted = new Map(audiences.map((a) => [a._id, a]));
  const groups = new Set(memberships.map((m) => m.groupId));
  return (topicId) => {
    const a = restricted.get(topicId);
    return !a || allows(a, userId, groups);
  };
}

export const allows = (a: Pick<TopicAudience, 'mode' | 'groupIds' | 'userIds'>, userId: string, groups: Set<string>) =>
  a.mode === 'public' || a.userIds.includes(userId) || a.groupIds.some((g) => groups.has(g));

/**
 * G15: whether this person sees only topics shared with their groups (or with them by name), and why. Their own
 * setting wins; otherwise any of their groups set to "members see only these topics" turns it on.
 */
export interface GroupsOnly { on: boolean; because: { kind: 'person' } | { kind: 'group'; groups: { id: string; name: string }[] } | null }
export async function groupsOnlyFor(ctx: Ctx, user: { _id: string; topicScope?: TopicScope }): Promise<GroupsOnly> {
  if (user.topicScope === 'groups') return { on: true, because: { kind: 'person' } };
  if (user.topicScope === 'all') return { on: false, because: { kind: 'person' } };
  const ids = (await ctx.store.groupMembers.find({ userId: user._id })).map((m) => m.groupId);
  const exclusive = ids.length ? await ctx.store.groups.find({ _id: { $in: ids }, exclusive: true }, { sort: { nameKey: 1 } }) : [];
  return exclusive.length ? { on: true, because: { kind: 'group', groups: exclusive.map((g) => ({ id: g._id, name: g.name })) } } : { on: false, because: null };
}

/**
 * Which curated topics this person may see: the G11 audience check, and with G15 "groups only" on, only topics whose
 * audience is restricted and includes them (through a group or by name). Public topics are then hidden.
 */
export async function topicAccess(ctx: Ctx, user: { _id: string; topicScope?: TopicScope }) {
  const [audiences, memberships, only] = await Promise.all([
    ctx.store.topicAudiences.find({ mode: 'restricted' }), ctx.store.groupMembers.find({ userId: user._id }), groupsOnlyFor(ctx, user),
  ]);
  const restricted = new Map(audiences.map((a) => [a._id, a]));
  const groups = new Set(memberships.map((m) => m.groupId));
  return {
    groupsOnly: only,
    allows: (topicId: string) => { const a = restricted.get(topicId); return a ? allows(a, user._id, groups) : !only.on; },
  };
}
