import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: fetchBaseQuery({
    baseUrl: '/api',
    credentials: 'include',
    prepareHeaders: (headers) => {
      headers.set('X-Requested-With', 'XMLHttpRequest');
      return headers;
    },
  }),
  tagTypes: [
    'Auth',
    'SuperAdmin',
    'Providers',
    'Settlements',
    'ProviderDashboard',
    'Areas',
    'Workers',
    'Customers',
    'CustomerDetail',
    'Invoices',
    'Payments',
    'Handovers',
    'WorkerDashboard',
    'Notifications',
    'Portal',
  ],
  endpoints: () => ({}),
});
