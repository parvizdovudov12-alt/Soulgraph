import type { SubscriptionConfig } from "./types";
import type { PaymentProvider, CreatePaymentRequestInput } from "./provider";
import type { SubscriptionStore } from "./storage";
import type {
  ApprovePaymentResult,
  PaymentInstructions,
  RejectPaymentResult,
  ReviewPaymentInput,
  SubscriptionPayment,
  UserPaidInput,
} from "./types";

export const SBP_MANUAL_PROVIDER_ID = "sbp_manual";

export class SbpManualProvider implements PaymentProvider {
  readonly id = SBP_MANUAL_PROVIDER_ID;

  constructor(
    private readonly store: SubscriptionStore,
    private readonly config: SubscriptionConfig,
  ) {}

  async createPaymentRequest(input: CreatePaymentRequestInput): Promise<SubscriptionPayment> {
    return this.store.createPayment({
      userId: input.userId,
      email: input.email,
      telegramChatId: input.telegramChatId,
      telegramUsername: input.telegramUsername ?? null,
      provider: this.id,
      planCode: this.config.planCode,
      amountRub: this.config.priceMonthRub,
    });
  }

  getPaymentInstructions(payment: SubscriptionPayment): PaymentInstructions {
    const details = this.config.sbpDetails || "Реквизиты СБП ещё не настроены. Напишите администратору.";
    const text = [
      "💳 Оплата подписки Soulgraph",
      "",
      `Сумма: ${payment.amountRub} ₽ / ${this.config.durationDays} дн.`,
      `Номер платежа: ${payment.id}`,
      "",
      "Переведите сумму по СБП:",
      details,
      "",
      "После оплаты нажмите «✅ Я оплатил».",
      "По желанию можно прислать скриншот чека или комментарий.",
    ].join("\n");

    return {
      paymentId: payment.id,
      amountRub: payment.amountRub,
      durationDays: this.config.durationDays,
      planCode: payment.planCode,
      details,
      text,
    };
  }

  async handleUserPaid(input: UserPaidInput): Promise<SubscriptionPayment> {
    return this.store.submitPayment({
      paymentId: input.paymentId,
      telegramChatId: input.telegramChatId,
      receiptNote: input.receiptNote,
      receiptFileId: input.receiptFileId,
    });
  }

  async approvePayment(input: ReviewPaymentInput): Promise<ApprovePaymentResult> {
    return this.store.approvePayment(
      input.paymentId,
      input.reviewerChatId,
      this.config.durationDays,
    );
  }

  async rejectPayment(input: ReviewPaymentInput): Promise<RejectPaymentResult> {
    return this.store.rejectPayment(input.paymentId, input.reviewerChatId);
  }
}

export function createDefaultPaymentProvider(
  store: SubscriptionStore,
  config: SubscriptionConfig,
): PaymentProvider {
  return new SbpManualProvider(store, config);
}
