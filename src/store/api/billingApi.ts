import { baseApi } from './baseApi';
import type { AuthUser } from '../slices/authSlice';

export const billingApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    // Auth
    getAuthStatus: builder.query<{ initialized: boolean; user: AuthUser | null }, void>({
      query: () => '/auth/status',
      providesTags: ['Auth'],
    }),
    setupPlatform: builder.mutation<
      { user: AuthUser },
      { name: string; phone: string; password: string; seedDemoData: boolean }
    >({
      query: (body) => ({ url: '/auth/setup', method: 'POST', body }),
      invalidatesTags: ['Auth', 'SuperAdmin', 'Providers', 'Notifications'],
    }),
    login: builder.mutation<{ user: AuthUser }, { phone: string; password: string }>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      invalidatesTags: ['Auth', 'Notifications'],
    }),
    logout: builder.mutation<{ ok: boolean }, void>({
      query: () => ({ url: '/auth/logout', method: 'POST' }),
      invalidatesTags: ['Auth'],
    }),
    changePassword: builder.mutation<
      { ok: boolean },
      { currentPassword: string; newPassword: string }
    >({
      query: (body) => ({ url: '/auth/change-password', method: 'POST', body }),
    }),

    // Notifications
    getNotifications: builder.query<
      { unreadCount: number; notifications: any[] },
      void
    >({
      query: () => '/notifications',
      providesTags: ['Notifications'],
    }),
    markNotificationRead: builder.mutation<{ ok: boolean }, string>({
      query: (id) => ({ url: `/notifications/${id}/read`, method: 'POST' }),
      invalidatesTags: ['Notifications'],
    }),
    markAllNotificationsRead: builder.mutation<{ ok: boolean }, void>({
      query: () => ({ url: '/notifications/read-all', method: 'POST' }),
      invalidatesTags: ['Notifications'],
    }),

    // Super Admin
    getSuperAdminDashboard: builder.query<any, string | void>({
      query: (period) =>
        period ? `/superadmin/dashboard?billingPeriod=${encodeURIComponent(period)}` : '/superadmin/dashboard',
      providesTags: ['SuperAdmin'],
    }),
    getSuperAdminProviders: builder.query<
      any,
      { search?: string; status?: string; page?: number; limit?: number }
    >({
      query: (params) => ({ url: '/superadmin/providers', params }),
      providesTags: ['Providers'],
    }),
    createProvider: builder.mutation<any, any>({
      query: (body) => ({ url: '/superadmin/providers', method: 'POST', body }),
      invalidatesTags: ['Providers', 'SuperAdmin', 'Notifications'],
    }),
    updateProvider: builder.mutation<any, { id: string; body: any }>({
      query: ({ id, body }) => ({ url: `/superadmin/providers/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Providers', 'SuperAdmin'],
    }),
    getProviderSummary: builder.query<any, { id: string; billingPeriod?: string }>({
      query: ({ id, billingPeriod }) =>
        billingPeriod
          ? `/superadmin/providers/${id}/summary?billingPeriod=${encodeURIComponent(billingPeriod)}`
          : `/superadmin/providers/${id}/summary`,
      providesTags: ['Providers'],
    }),
    getSuperAdminSettlements: builder.query<any, void>({
      query: () => '/superadmin/settlements',
      providesTags: ['Settlements'],
    }),
    createSettlementInvoice: builder.mutation<any, any>({
      query: (body) => ({ url: '/superadmin/settlements', method: 'POST', body }),
      invalidatesTags: ['Settlements', 'SuperAdmin'],
    }),
    adjustSettlementInvoice: builder.mutation<any, { id: string; body: any }>({
      query: ({ id, body }) => ({
        url: `/superadmin/settlements/invoices/${id}/adjust`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['Settlements', 'SuperAdmin'],
    }),
    verifySettlementPayment: builder.mutation<any, string>({
      query: (id) => ({ url: `/superadmin/settlements/payments/${id}/verify`, method: 'POST' }),
      invalidatesTags: ['Settlements', 'SuperAdmin', 'Notifications'],
    }),
    rejectSettlementPayment: builder.mutation<any, { id: string; reason: string }>({
      query: ({ id, reason }) => ({
        url: `/superadmin/settlements/payments/${id}/reject`,
        method: 'POST',
        body: { reason },
      }),
      invalidatesTags: ['Settlements', 'SuperAdmin', 'Notifications'],
    }),
    getSuperAdminAuditLogs: builder.query<any, void>({
      query: () => '/superadmin/audit-logs',
    }),
    getSuperAdminSettlementReceiptUrl: builder.query<any, string>({
      query: (paymentId) => `/superadmin/settlements/receipts/${paymentId}/url`,
    }),

    // Provider
    getProviderDashboard: builder.query<any, string | void>({
      query: (period) =>
        period ? `/provider/dashboard?billingPeriod=${encodeURIComponent(period)}` : '/provider/dashboard',
      providesTags: ['ProviderDashboard'],
    }),
    getProviderAreas: builder.query<any, string | void>({
      query: (period) =>
        period ? `/provider/areas?billingPeriod=${encodeURIComponent(period)}` : '/provider/areas',
      providesTags: ['Areas'],
    }),
    createArea: builder.mutation<any, any>({
      query: (body) => ({ url: '/provider/areas', method: 'POST', body }),
      invalidatesTags: ['Areas', 'ProviderDashboard'],
    }),
    updateArea: builder.mutation<any, { id: string; body: any }>({
      query: ({ id, body }) => ({ url: `/provider/areas/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Areas', 'ProviderDashboard'],
    }),
    getProviderWorkers: builder.query<any, void>({
      query: () => '/provider/workers',
      providesTags: ['Workers'],
    }),
    createWorker: builder.mutation<any, any>({
      query: (body) => ({ url: '/provider/workers', method: 'POST', body }),
      invalidatesTags: ['Workers', 'Areas', 'ProviderDashboard'],
    }),
    updateWorker: builder.mutation<any, { id: string; body: any }>({
      query: ({ id, body }) => ({ url: `/provider/workers/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Workers', 'Areas'],
    }),
    getWorkerHistory: builder.query<any, string>({
      query: (id) => `/provider/workers/${id}/history`,
      providesTags: ['Workers', 'Handovers', 'Payments'],
    }),
    getProviderCustomers: builder.query<any, Record<string, any>>({
      query: (params) => ({ url: '/provider/customers', params }),
      providesTags: ['Customers'],
    }),
    createCustomer: builder.mutation<any, any>({
      query: (body) => ({ url: '/provider/customers', method: 'POST', body }),
      invalidatesTags: ['Customers', 'ProviderDashboard', 'Invoices', 'Areas', 'Workers'],
    }),
    getCustomerProfile: builder.query<any, string>({
      query: (id) => `/provider/customers/${id}`,
      providesTags: ['CustomerDetail', 'Payments', 'Invoices'],
    }),
    updateCustomer: builder.mutation<any, { id: string; body: any }>({
      query: ({ id, body }) => ({ url: `/provider/customers/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Customers', 'CustomerDetail', 'ProviderDashboard'],
    }),
    generateCustomerPortalLink: builder.mutation<{ portalToken: string }, string>({
      query: (id) => ({ url: `/provider/customers/${id}/portal-link`, method: 'POST' }),
      invalidatesTags: ['CustomerDetail', 'Customers'],
    }),
    revokeCustomerPortalLink: builder.mutation<{ revoked: boolean }, string>({
      query: (id) => ({ url: `/provider/customers/${id}/portal-link`, method: 'DELETE' }),
      invalidatesTags: ['CustomerDetail', 'Customers'],
    }),
    getProviderInvoices: builder.query<any, Record<string, any>>({
      query: (params) => ({ url: '/provider/invoices', params }),
      providesTags: ['Invoices'],
    }),
    generateInvoices: builder.mutation<any, { billingPeriod?: string }>({
      query: (body) => ({ url: '/provider/invoices/generate', method: 'POST', body }),
      invalidatesTags: ['Invoices', 'Customers', 'CustomerDetail', 'ProviderDashboard'],
    }),
    recordProviderCustomerPayment: builder.mutation<
      any,
      {
        customerId: string;
        amountPkr: number;
        paymentMethod: string;
        collectedByWorkerId?: string | null;
        targetBillingPeriod?: string | null;
        selectedInvoiceIds?: string[];
        transactionReference?: string;
        notes?: string;
        idempotencyKey?: string;
      }
    >({
      query: ({ customerId, ...body }) => ({
        url: `/provider/customers/${customerId}/payments`,
        method: 'POST',
        body,
      }),
      invalidatesTags: [
        'CustomerDetail',
        'Customers',
        'Invoices',
        'Payments',
        'Workers',
        'ProviderDashboard',
        'Notifications',
      ],
    }),
    allocateCustomerCredit: builder.mutation<
      any,
      { customerId: string; selectedInvoiceIds?: string[]; amountPkr?: number }
    >({
      query: ({ customerId, ...body }) => ({
        url: `/provider/customers/${customerId}/allocate-credit`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['CustomerDetail', 'Customers', 'Invoices', 'ProviderDashboard'],
    }),
    generateCustomerInvoice: builder.mutation<
      any,
      { customerId: string; billingPeriod?: string; cycleStartDate?: string; monthsAhead?: number }
    >({
      query: ({ customerId, ...body }) => ({
        url: `/provider/customers/${customerId}/invoices/generate`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['CustomerDetail', 'Customers', 'Invoices', 'ProviderDashboard'],
    }),
    adjustCustomerInvoice: builder.mutation<
      any,
      { invoiceId: string; action: 'ADJUST' | 'CANCEL'; adjustmentPkr?: number; reason: string }
    >({
      query: ({ invoiceId, ...body }) => ({
        url: `/provider/invoices/${invoiceId}/adjust`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['CustomerDetail', 'Customers', 'Invoices', 'ProviderDashboard'],
    }),
    getProviderPayments: builder.query<any, Record<string, any>>({
      query: (params) => ({ url: '/provider/payments', params }),
      providesTags: ['Payments'],
    }),
    verifyCustomerPayment: builder.mutation<any, { id: string; notes?: string }>({
      query: ({ id, notes }) => ({
        url: `/provider/payments/${id}/verify`,
        method: 'POST',
        body: { notes },
      }),
      invalidatesTags: [
        'Payments',
        'Invoices',
        'Customers',
        'CustomerDetail',
        'ProviderDashboard',
        'Notifications',
      ],
    }),
    rejectCustomerPayment: builder.mutation<any, { id: string; reason: string }>({
      query: ({ id, reason }) => ({
        url: `/provider/payments/${id}/reject`,
        method: 'POST',
        body: { reason },
      }),
      invalidatesTags: ['Payments', 'CustomerDetail', 'ProviderDashboard', 'Notifications'],
    }),
    reverseCustomerPayment: builder.mutation<any, { id: string; reason: string }>({
      query: ({ id, reason }) => ({
        url: `/provider/payments/${id}/reverse`,
        method: 'POST',
        body: { reason },
      }),
      invalidatesTags: [
        'Payments',
        'Invoices',
        'Customers',
        'CustomerDetail',
        'ProviderDashboard',
        'Workers',
      ],
    }),
    getProviderHandovers: builder.query<any, void>({
      query: () => '/provider/cash-handovers',
      providesTags: ['Handovers'],
    }),
    confirmCashHandover: builder.mutation<any, string>({
      query: (id) => ({ url: `/provider/cash-handovers/${id}/confirm`, method: 'POST' }),
      invalidatesTags: ['Handovers', 'Workers', 'ProviderDashboard', 'Notifications'],
    }),
    rejectCashHandover: builder.mutation<any, { id: string; reason: string }>({
      query: ({ id, reason }) => ({
        url: `/provider/cash-handovers/${id}/reject`,
        method: 'POST',
        body: { reason },
      }),
      invalidatesTags: ['Handovers', 'Workers', 'Notifications'],
    }),
    getProviderReports: builder.query<any, Record<string, any>>({
      query: (params) => ({ url: '/provider/reports', params }),
      providesTags: ['Invoices', 'Payments'],
    }),
    getProviderSettlements: builder.query<any, void>({
      query: () => '/provider/settlements',
      providesTags: ['Settlements'],
    }),
    authorizeSettlementUpload: builder.mutation<
      any,
      { settlementInvoiceId: string; mimeType: string; bytes: number; filename?: string }
    >({
      query: (body) => ({ url: '/provider/settlements/upload-auth', method: 'POST', body }),
    }),
    submitProviderSettlementPayment: builder.mutation<
      any,
      {
        settlementInvoiceId: string;
        amountPkr: number;
        paymentMethod: string;
        transactionReference: string;
        notes?: string;
        uploadTicketId?: string;
        publicId?: string;
      }
    >({
      query: (body) => ({
        url: '/provider/settlements/pay',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Settlements', 'Notifications'],
    }),
    getProviderReceiptUrl: builder.query<any, string>({
      query: (paymentId) => `/provider/receipts/${paymentId}/url`,
    }),
    removeProviderPaymentReceipt: builder.mutation<any, string>({
      query: (paymentId) => ({
        url: `/provider/payments/${paymentId}/receipt`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Payments', 'CustomerDetail'],
    }),
    authorizePaymentAttachmentUpload: builder.mutation<
      any,
      { paymentId: string; mimeType: string; bytes: number; filename?: string }
    >({
      query: ({ paymentId, ...body }) => ({
        url: `/provider/payments/${paymentId}/attachments/upload-auth`,
        method: 'POST',
        body,
      }),
    }),
    addPaymentAttachment: builder.mutation<
      any,
      { paymentId: string; uploadTicketId: string; publicId: string }
    >({
      query: ({ paymentId, ...body }) => ({
        url: `/provider/payments/${paymentId}/attachments`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Payments', 'CustomerDetail'],
    }),
    getPaymentAttachmentUrl: builder.query<any, { paymentId: string; publicId: string }>({
      query: ({ paymentId, publicId }) =>
        `/provider/payments/${paymentId}/attachments/url?publicId=${encodeURIComponent(publicId)}`,
    }),
    removePaymentAttachment: builder.mutation<any, { paymentId: string; publicId: string }>({
      query: ({ paymentId, publicId }) => ({
        url: `/provider/payments/${paymentId}/attachments`,
        method: 'DELETE',
        body: { publicId },
      }),
      invalidatesTags: ['Payments', 'CustomerDetail'],
    }),
    getProviderProfile: builder.query<any, void>({
      query: () => '/provider/profile',
      providesTags: ['Auth', 'ProviderDashboard'],
    }),
    authorizeProviderLogoUpload: builder.mutation<
      any,
      { mimeType: string; bytes: number; filename?: string }
    >({
      query: (body) => ({ url: '/provider/profile/logo/upload-auth', method: 'POST', body }),
    }),
    saveProviderLogo: builder.mutation<any, { uploadTicketId: string; publicId: string }>({
      query: (body) => ({ url: '/provider/profile/logo', method: 'POST', body }),
      invalidatesTags: ['Auth', 'ProviderDashboard'],
    }),
    removeProviderLogo: builder.mutation<any, void>({
      query: () => ({ url: '/provider/profile/logo', method: 'DELETE' }),
      invalidatesTags: ['Auth', 'ProviderDashboard'],
    }),

    // Worker
    getWorkerDashboard: builder.query<any, void>({
      query: () => '/worker/dashboard',
      providesTags: ['WorkerDashboard', 'Handovers'],
    }),
    getWorkerCustomers: builder.query<any, { search?: string; areaId?: string }>({
      query: (params) => ({ url: '/worker/customers', params }),
      providesTags: ['WorkerDashboard', 'Customers'],
    }),
    getWorkerCustomerDetail: builder.query<any, string>({
      query: (id) => `/worker/customers/${id}`,
      providesTags: ['WorkerDashboard', 'CustomerDetail'],
    }),
    collectWorkerCash: builder.mutation<any, any>({
      query: (body) => ({ url: '/worker/collections', method: 'POST', body }),
      invalidatesTags: ['WorkerDashboard', 'Customers', 'CustomerDetail', 'Payments'],
    }),
    getWorkerCollections: builder.query<any, void>({
      query: () => '/worker/collections',
      providesTags: ['WorkerDashboard'],
    }),
    getWorkerHandovers: builder.query<any, void>({
      query: () => '/worker/cash-handovers',
      providesTags: ['Handovers', 'WorkerDashboard'],
    }),
    submitWorkerHandover: builder.mutation<any, { amountPkr: number; notes?: string }>({
      query: (body) => ({ url: '/worker/cash-handovers', method: 'POST', body }),
      invalidatesTags: ['Handovers', 'WorkerDashboard'],
    }),

    // Public Customer Portal
    getCustomerPortal: builder.query<any, string>({
      query: (token) => `/public/customer/${encodeURIComponent(token)}`,
      providesTags: ['Portal'],
    }),
    authorizePortalUpload: builder.mutation<
      any,
      { token: string; mimeType: string; bytes: number; filename?: string }
    >({
      query: ({ token, ...body }) => ({
        url: `/public/customer/${encodeURIComponent(token)}/payments/upload-auth`,
        method: 'POST',
        body,
      }),
    }),
    submitPortalPayment: builder.mutation<
      any,
      {
        token: string;
        billingPeriod: string;
        paymentMethod: string;
        amountPkr: number;
        transactionReference: string;
        notes?: string;
        uploadTicketId: string;
        publicId: string;
      }
    >({
      query: ({ token, ...body }) => ({
        url: `/public/customer/${encodeURIComponent(token)}/payments`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Portal'],
    }),
    getPortalReceiptUrl: builder.query<any, { token: string; paymentId: string }>({
      query: ({ token, paymentId }) =>
        `/public/customer/${encodeURIComponent(token)}/receipts/${paymentId}/url`,
    }),
    authorizePortalReceiptReplace: builder.mutation<
      any,
      { token: string; paymentId: string; mimeType: string; bytes: number; filename?: string }
    >({
      query: ({ token, paymentId, ...body }) => ({
        url: `/public/customer/${encodeURIComponent(token)}/payments/${paymentId}/receipt/upload-auth`,
        method: 'POST',
        body,
      }),
    }),
    replacePortalReceipt: builder.mutation<
      any,
      { token: string; paymentId: string; uploadTicketId: string; publicId: string }
    >({
      query: ({ token, paymentId, ...body }) => ({
        url: `/public/customer/${encodeURIComponent(token)}/payments/${paymentId}/receipt`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['Portal'],
    }),
    removePortalReceipt: builder.mutation<any, { token: string; paymentId: string }>({
      query: ({ token, paymentId }) => ({
        url: `/public/customer/${encodeURIComponent(token)}/payments/${paymentId}/receipt`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Portal'],
    }),
  }),
});

export const {
  useGetAuthStatusQuery,
  useSetupPlatformMutation,
  useLoginMutation,
  useLogoutMutation,
  useChangePasswordMutation,
  useGetNotificationsQuery,
  useMarkNotificationReadMutation,
  useMarkAllNotificationsReadMutation,
  useGetSuperAdminDashboardQuery,
  useGetSuperAdminProvidersQuery,
  useCreateProviderMutation,
  useUpdateProviderMutation,
  useGetProviderSummaryQuery,
  useGetSuperAdminSettlementsQuery,
  useCreateSettlementInvoiceMutation,
  useAdjustSettlementInvoiceMutation,
  useVerifySettlementPaymentMutation,
  useRejectSettlementPaymentMutation,
  useGetSuperAdminAuditLogsQuery,
  useLazyGetSuperAdminSettlementReceiptUrlQuery,
  useGetProviderDashboardQuery,
  useGetProviderAreasQuery,
  useCreateAreaMutation,
  useUpdateAreaMutation,
  useGetProviderWorkersQuery,
  useCreateWorkerMutation,
  useUpdateWorkerMutation,
  useGetWorkerHistoryQuery,
  useGetProviderCustomersQuery,
  useCreateCustomerMutation,
  useGetCustomerProfileQuery,
  useUpdateCustomerMutation,
  useGenerateCustomerPortalLinkMutation,
  useRevokeCustomerPortalLinkMutation,
  useGetProviderInvoicesQuery,
  useGenerateInvoicesMutation,
  useRecordProviderCustomerPaymentMutation,
  useAllocateCustomerCreditMutation,
  useGenerateCustomerInvoiceMutation,
  useAdjustCustomerInvoiceMutation,
  useGetProviderPaymentsQuery,
  useVerifyCustomerPaymentMutation,
  useRejectCustomerPaymentMutation,
  useReverseCustomerPaymentMutation,
  useGetProviderHandoversQuery,
  useConfirmCashHandoverMutation,
  useRejectCashHandoverMutation,
  useGetProviderReportsQuery,
  useGetProviderSettlementsQuery,
  useAuthorizeSettlementUploadMutation,
  useSubmitProviderSettlementPaymentMutation,
  useLazyGetProviderReceiptUrlQuery,
  useRemoveProviderPaymentReceiptMutation,
  useAuthorizePaymentAttachmentUploadMutation,
  useAddPaymentAttachmentMutation,
  useLazyGetPaymentAttachmentUrlQuery,
  useRemovePaymentAttachmentMutation,
  useGetProviderProfileQuery,
  useAuthorizeProviderLogoUploadMutation,
  useSaveProviderLogoMutation,
  useRemoveProviderLogoMutation,
  useGetWorkerDashboardQuery,
  useGetWorkerCustomersQuery,
  useGetWorkerCustomerDetailQuery,
  useCollectWorkerCashMutation,
  useGetWorkerCollectionsQuery,
  useGetWorkerHandoversQuery,
  useSubmitWorkerHandoverMutation,
  useGetCustomerPortalQuery,
  useAuthorizePortalUploadMutation,
  useSubmitPortalPaymentMutation,
  useLazyGetPortalReceiptUrlQuery,
  useAuthorizePortalReceiptReplaceMutation,
  useReplacePortalReceiptMutation,
  useRemovePortalReceiptMutation,
} = billingApi;
