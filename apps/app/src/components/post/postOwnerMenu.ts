import type { ActionMenuItem } from '@/components/ui/ActionMenu';

export function isPostOwnerActionEligible(
  selectedProfileId: string | null | undefined,
  post: { content: unknown; profile: { id: string }; state: string },
): boolean {
  return Boolean(
    selectedProfileId &&
    post.state === 'ACTIVE' &&
    post.content &&
    post.profile.id === selectedProfileId,
  );
}

export function createPostOwnerMenuItems({
  eligible,
  icons,
  items,
  onDelete,
  onEdit,
}: {
  eligible: boolean;
  icons?: { delete?: ActionMenuItem['icon']; edit?: ActionMenuItem['icon'] };
  items: readonly ActionMenuItem[];
  onDelete: () => void;
  onEdit?: () => void;
}): readonly ActionMenuItem[] {
  if (!eligible) {
    return items;
  }
  return [
    ...items,
    ...(onEdit
      ? [
          {
            accessibilityLabel: '게시글 수정',
            icon: icons?.edit,
            key: 'edit-post',
            label: '수정',
            onSelect: onEdit,
          },
        ]
      : []),
    {
      accessibilityLabel: '게시글 삭제',
      icon: icons?.delete,
      key: 'delete-post',
      label: '삭제',
      onSelect: onDelete,
      tone: 'danger',
    },
  ];
}
