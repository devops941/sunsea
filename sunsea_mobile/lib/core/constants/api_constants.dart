/// Network configuration and API endpoints matching the Sunsea Node.js backend.
class ApiConstants {
  ApiConstants._();

  //static const String _productionBaseUrl = 'http://192.168.1.16:5000/api';
  static const String _productionBaseUrl = 'https://106.51.102.83/api';


  static String get baseUrl => _productionBaseUrl;

  // Auth endpoints (Resolves strictly to http://localhost:5000/api/auth/...)
  static const String login = '/auth/login';
  static const String logout = '/auth/logout';
  static const String logoutAllSessions = '/auth/logout-all-sessions';
  static const String sendOtp = '/auth/password-reset/send-otp';
  static const String verifyOtp = '/auth/password-reset/verify-otp';
  static const String resetPasswordOtp = '/auth/password-reset/reset-otp';
  static const String forceChangePassword = '/auth/force-change-password';
  static const String changePasswordEndpoint = '/auth/change-password';

  /// Full Login API URL
  static String get fullLoginUrl => '$baseUrl$login';

  // Employee profile endpoints
  static const String employeesMe = '/employees/me';

  // Sales Rep customer endpoints
  static const String salesRepsMyCustomers = '/sales-reps/my-customers';

  // Sales Rep In-Hand Cash Balance & Handover endpoints
  static String salesRepInHandBalance(String repId) => '/sales-reps/$repId/in-hand-balance';
  static String salesRepHandovers(String repId) => '/sales-reps/$repId/handovers';

  // Daily Route & Collection Sheet endpoints (/daily-entries)
  static const String chequeUploadFallbackRepId =
      '51c7277e-0f6d-46c7-b536-e3b058437ecb';
  static String salesRepUploadCheque(String repId) {
    final trimmed = repId.trim();
    final effectiveId =
        trimmed.isNotEmpty ? trimmed : chequeUploadFallbackRepId;
    return '/sales-reps/$effectiveId/daily-entries/upload-cheque';
  }
  static String salesRepDailyEntries(String repId, {String? date}) {
    if (date != null && date.trim().isNotEmpty) {
      return '/sales-reps/$repId/daily-entries?date=${date.trim()}';
    }
    return '/sales-reps/$repId/daily-entries';
  }
  static String salesRepDeleteDailyEntry(String repId, String entryId) =>
      '/sales-reps/$repId/daily-entries/$entryId';

  // Sales Rep Reminders endpoint (active follow-up / reminder entries)
  static String salesRepReminders(String repId) => '/sales-reps/$repId/reminders';
  static String salesRepResolveReminder(String repId, String entryId) =>
      '/sales-reps/$repId/reminders/$entryId/resolve';
}
