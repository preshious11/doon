export type NotificationKind = 'signal' | 'result' | 'alert' | 'stop' | 'recap';

export type NotificationGroupLabel = 'Today' | 'Earlier';

export type NotificationItem = {
  id: string;
  kind: NotificationKind;
  title: string;
  detail: string;
  timeLabel: string;
  unread: boolean;
};

export type NotificationGroup = {
  label: NotificationGroupLabel;
  items: NotificationItem[];
};
