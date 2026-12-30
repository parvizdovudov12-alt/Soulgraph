export type SubscriptionStatus = "active" | "expired";

export type PaymentStatus = "pending" | "submitted" | "approved" | "rejected";

export type PaymentProviderId = "sbp_manual" | "yookassa" | "telegram_stars" | string;

export interface SubscriptionUserRef {
  id: string;
  email: string | null;
  telegramId?: string | null;
}

export interface UserSubscription {
  userId: string;
  email: string | null;
  telegramChatId: string | null;
  telegramUsername: string | null;
  status: SubscriptionStatus;
  planCode: string;
  expiresAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface SubscriptionPayment {
  id: string;
  userId: string;
  email: string | null;
  telegramChatId: string | null;
  telegramUsername: string | null;
  provider: PaymentProviderId;
  planCode: string;
  amountRub: number;
  status: PaymentStatus;
  receiptNote: string | null;
  receiptFileId: string | null;
  createdAt: Date;
  reviewedAt: Date | null;
  reviewedBy: string | null;
}

export interface SubscriptionConfig {
  botToken: string;
  adminChatId: string;
  sbpDetails: string;
  priceMonthRub: number;
  durationDays: number;
  botUsername: string;
  botMode: "webhook" | "polling";
  webhookSecret: string;
  publicAppUrl: string;
  planCode: string;
  linkSecret: string;
}

export interface PaymentInstructions {
  paymentId: string;
  amountRub: number;
  durationDays: number;
  planCode: string;
  details: string;
  text: string;
}

export interface UserPaidInput {
  paymentId: string;
  telegramChatId: string;
  receiptNote?: string | null;
  receiptFileId?: string | null;
}

export interface ReviewPaymentInput {
  paymentId: string;
  reviewerChatId: string;
}

export interface ApprovePaymentResult {
  payment: SubscriptionPayment;
  subscription: UserSubscription;
  alreadyProcessed: boolean;
}

export interface RejectPaymentResult {
  payment: SubscriptionPayment;
  alreadyProcessed: boolean;
}

export interface SubscriptionStatusView {
  active: boolean;
  expiresAt: string | null;
  planCode: string | null;
  botUrl: string | null;
}

export interface TelegramFrom {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export interface TelegramChat {
  id: number;
  type?: string;
  username?: string;
}

export interface TelegramPhotoSize {
  file_id: string;
  file_unique_id?: string;
  width?: number;
  height?: number;
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramFrom;
  chat: TelegramChat;
  text?: string;
  caption?: string;
  photo?: TelegramPhotoSize[];
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramFrom;
  data?: string;
  message?: TelegramMessage;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

export interface TelegramApi {
  sendMessage(input: {
    chatId: string;
    text: string;
    replyMarkup?: unknown;
  }): Promise<{ messageId: number } | null>;
  sendPhoto(input: {
    chatId: string;
    fileId: string;
    caption?: string;
    replyMarkup?: unknown;
  }): Promise<{ messageId: number } | null>;
  editMessageText(input: {
    chatId: string;
    messageId: number;
    text: string;
    replyMarkup?: unknown;
  }): Promise<void>;
  answerCallbackQuery(input: {
    callbackQueryId: string;
    text?: string;
    showAlert?: boolean;
  }): Promise<void>;
  getUpdates(offset: number, timeoutSeconds: number): Promise<TelegramUpdate[]>;
  setWebhook(url: string, secret?: string): Promise<void>;
  deleteWebhook(): Promise<void>;
}

export interface SubscriptionUserLookup {
  getUser(id: string): Promise<SubscriptionUserRef | undefined>;
  findUserByEmail(email: string): Promise<SubscriptionUserRef | undefined>;
  updateUserTelegramId?(userId: string, telegramId: string): Promise<unknown>;
}
