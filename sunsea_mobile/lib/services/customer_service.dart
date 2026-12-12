import 'package:flutter/foundation.dart';
import '../core/constants/api_constants.dart';
import '../core/network/api_client.dart';
import '../features/customers/models/customer_model.dart';
import '../models/user_model.dart';
import 'auth_service.dart';
import 'daily_route_service.dart';

/// Service responsible for fetching live assigned customers and customer details for the sales representative.
class CustomerService {
  final ApiClient _apiClient;

  CustomerService({ApiClient? apiClient}) : _apiClient = apiClient ?? ApiClient();

  /// Fetches the live assigned customers for the logged-in sales rep / manager.
  /// Never returns mock customers as real data.
  Future<List<CustomerModel>> fetchAssignedCustomers({
    String? token,
    UserModel? user,
    String? salesRepId,
  }) async {
    final effectiveToken = token ??
        user?.token ??
        AuthService.currentLoggedInUser?.token ??
        ApiClient.globalAuthToken;

    if (effectiveToken != null && effectiveToken.isNotEmpty) {
      _apiClient.setAuthToken(effectiveToken);
    }

    String? effectiveRepId = salesRepId ??
        user?.salesRepId ??
        AuthService.currentLoggedInUser?.salesRepId;

    if (effectiveRepId == null || effectiveRepId.isEmpty) {
      try {
        final dailyRouteService = DailyRouteService(apiClient: _apiClient);
        effectiveRepId = await dailyRouteService.resolveEffectiveRepId(
          user: user ?? AuthService.currentLoggedInUser,
          token: effectiveToken,
        );
      } catch (_) {
        // If resolution fails, leave as null so the backend can resolve from req.user
      }
    }

    // Try primary endpoint: GET /sales-reps/my-customers
    final queryParam = (effectiveRepId != null && effectiveRepId.isNotEmpty)
        ? '?salesRepId=$effectiveRepId'
        : '';
    final url = '${ApiConstants.salesRepsMyCustomers}$queryParam';

    try {
      debugPrint('👥 [CustomerService] Fetching assigned customers from $url...');
      final response = await _apiClient.get(url);

      if (response is Map<String, dynamic>) {
        final data = response['data'];
        if (data is List) {
          final customers = data
              .whereType<Map<String, dynamic>>()
              .map(CustomerModel.fromApiJson)
              .toList();
          debugPrint('✅ [CustomerService] Successfully loaded ${customers.length} assigned customers from API');
          return customers;
        }
      }
    } catch (e) {
      debugPrint('⚠️ [CustomerService] Primary $url failed: $e, trying allocated-customers fallback...');
      // Secondary fallback: GET /sales-reps/:id/allocated-customers
      if (effectiveRepId != null && effectiveRepId.isNotEmpty) {
        try {
          final allocatedUrl = '/sales-reps/$effectiveRepId/allocated-customers';
          final allocatedResponse = await _apiClient.get(allocatedUrl);
          if (allocatedResponse is Map<String, dynamic> && allocatedResponse['data'] is List) {
            final customers = (allocatedResponse['data'] as List)
                .whereType<Map<String, dynamic>>()
                .map(CustomerModel.fromApiJson)
                .toList();
            debugPrint('✅ [CustomerService] Successfully loaded ${customers.length} allocated customers from fallback');
            return customers;
          }
        } catch (fallbackErr) {
          debugPrint('⚠️ [CustomerService] Allocated fallback also failed: $fallbackErr');
        }
      }
      debugPrint('⚠️ [CustomerService] Could not load assigned customers: $e');
      return [];
    }

    return [];
  }

  /// Fetches real customer payment records / collection vouchers from existing ERP API:
  /// GET /accounts/receivable/:customerId
  Future<List<CollectionHistoryItem>> fetchCustomerPaymentHistory(
    String customerId, {
    String? token,
  }) async {
    final effectiveToken = token ??
        AuthService.currentLoggedInUser?.token ??
        ApiClient.globalAuthToken;

    if (effectiveToken != null && effectiveToken.isNotEmpty) {
      _apiClient.setAuthToken(effectiveToken);
    }

    final sanitizedId = customerId.trim();
    if (sanitizedId.isEmpty) return [];

    final url = '/accounts/receivable/$sanitizedId';
    try {
      debugPrint('📜 [CustomerService] Fetching payment history from $url...');
      final response = await _apiClient.get(url);

      if (response is Map<String, dynamic>) {
        final data = response['data'] is Map<String, dynamic>
            ? response['data'] as Map<String, dynamic>
            : response;

        final rawHistory = data['collectionHistory'];
        if (rawHistory is List) {
          final items = rawHistory
              .whereType<Map<String, dynamic>>()
              .map(CollectionHistoryItem.fromApiJson)
              .toList();
          debugPrint('✅ [CustomerService] Loaded ${items.length} real payment records for customer $sanitizedId');
          return items;
        }
      }
    } catch (e) {
      debugPrint('⚠️ [CustomerService] Failed to load payment history for $sanitizedId: $e');
      rethrow;
    }

    return [];
  }

  /// Fetches cheque collection entries for the given customer from:
  /// GET /sales-reps/:repId/collection-entries?paymentMode=CHEQUE
  /// Returns [] on any error — cheque history is supplementary and must not break the main history.
  Future<List<CollectionHistoryItem>> fetchCustomerChequeHistory(
    String customerId, {
    String? token,
  }) async {
    try {
      final effectiveToken = token ??
          AuthService.currentLoggedInUser?.token ??
          ApiClient.globalAuthToken;

      if (effectiveToken != null && effectiveToken.isNotEmpty) {
        _apiClient.setAuthToken(effectiveToken);
      }

      final sanitizedId = customerId.trim();
      if (sanitizedId.isEmpty) return [];

      final repId = await DailyRouteService(apiClient: _apiClient)
          .resolveEffectiveRepId(token: effectiveToken);
      if (repId.isEmpty) {
        debugPrint('⚠️ [CustomerService] Cannot fetch cheque history: repId is empty');
        return [];
      }

      final url = '/sales-reps/$repId/collection-entries?paymentMode=CHEQUE';
      debugPrint('🧾 [CustomerService] Fetching cheque history from $url...');
      final response = await _apiClient.get(url);

      List<dynamic>? entriesList;
      if (response is Map<String, dynamic>) {
        final dataPayload = response['data'];
        if (dataPayload is Map<String, dynamic>) {
          entriesList = dataPayload['entries'] as List?;
        } else if (dataPayload is List) {
          entriesList = dataPayload;
        }
      }

      if (entriesList == null) {
        debugPrint('⚠️ [CustomerService] No cheque entries found in response');
        return [];
      }

      final filtered = entriesList
          .whereType<Map<String, dynamic>>()
          .where((entry) => entry['customerId']?.toString() == sanitizedId)
          .toList();

      final items = filtered.map((entry) {
        final rawStatus = entry['status']?.toString() ?? '';
        final friendlyStatus = switch (rawStatus) {
          'CHEQUE_PENDING' => 'Pending',
          'CHEQUE_HANDED_OVER' => 'Handed Over',
          'CHEQUE_APPROVED' => 'Approved',
          'CHEQUE_REJECTED' => 'Rejected',
          _ => '',
        };

        return CollectionHistoryItem.fromApiJson({
          'amount': entry['collectedAmount'],
          'date': entry['entryDate'],
          'paymentMode': 'CHEQUE',
          'referenceNo': entry['referenceNo'],
          'voucherNo': 'Cheque',
          'narration': friendlyStatus,
          'postedToLedger': false,
        });
      }).toList();

      debugPrint('✅ [CustomerService] Loaded ${items.length} cheque records for customer $sanitizedId');
      return items;
    } catch (e) {
      debugPrint('⚠️ [CustomerService] Failed to load cheque history for $customerId: $e');
      return [];
    }
  }
}
