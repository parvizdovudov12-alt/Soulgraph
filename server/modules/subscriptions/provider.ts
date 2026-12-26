import type {
  ApprovePaymentResult,
  PaymentInstructions,
  RejectPaymentResult,
  ReviewPaymentInput,
  SubscriptionPayment,
  UserPaidInput,
} from "./types";

export interface CreatePaymentRequestInput {
  userId: string;
  email: string | null;
  telegramChatId: string;
  telegramUsername?: string | null;
}

export interface PaymentProvider {
  readonly id: string;
  createPaymentRequest(input: CreatePaymentRequestInput): Promise<SubscriptionPayment>;
  getPaymentInstructions(payment: SubscriptionPayment): PaymentInstructions;
  handleUserPaid(input: UserPaidInput): Promise<SubscriptionPayment>;
  approvePayment(input: ReviewPaymentInput): Promise<ApprovePaymentResult>;
  rejectPayment(input: ReviewPaymentInput): Promise<RejectPaymentResult>;
}
