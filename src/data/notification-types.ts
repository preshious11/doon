export type NotificationKind =
  | 'buy_signal'
  | 'sell_signal'
  | 'target'
  | 'stopped'
  | 'expired'
  | 'closed'
  | 'alert'
  | 'news';

export type NotificationGroupLabel = 'Today' | 'Earlier';

export type NotificationRoute = {
  pathname: string;
  params?: Record<string, string>;
};

export type NotificationItem = {
  id: string;
  kind: NotificationKind;
  categoryLabel: string;
  title: string;
  detail: string;
  timeLabel: string;
  at: number;
  unread: boolean;
  route?: NotificationRoute;
};

export type NotificationGroup = {
  label: NotificationGroupLabel;
  items: NotificationItem[];
};
