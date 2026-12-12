import 'package:flutter/material.dart';

enum CustomerStatus {
  paidToday,
  pending,
  followUp,
}

class CollectionHistoryItem {
  final String date;
  final String amount;
  final String paymentMode;
  final String receiptNumber;
  final String? referenceNo;
  final String? narration;
  final bool postedToLedger;
  final String rawDate;

  const CollectionHistoryItem({
    required this.date,
    required this.amount,
    required this.paymentMode,
    required this.receiptNumber,
    this.referenceNo,
    this.narration,
    this.postedToLedger = true,
    this.rawDate = '',
  });

  factory CollectionHistoryItem.fromApiJson(Map<String, dynamic> json) {
    final rawAmt = json['amount'];
    final double amountNum = (rawAmt is num)
        ? rawAmt.toDouble()
        : (double.tryParse(rawAmt?.toString() ?? '0') ?? 0.0);
    final formattedAmt = amountNum == amountNum.truncateToDouble()
        ? '₹${amountNum.toInt().toString().replaceAllMapped(RegExp(r'(\d{1,3})(?=(\d{3})+(?!\d))'), (m) => '${m[1]},')}'
        : '₹${amountNum.toStringAsFixed(2)}';

    final rawDate = json['date']?.toString() ?? '';
    String formattedDate = rawDate;
    if (rawDate.isNotEmpty) {
      try {
        final parsed = DateTime.parse(rawDate);
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        formattedDate = '${parsed.day.toString().padLeft(2, '0')} ${months[parsed.month - 1]} ${parsed.year}';
      } catch (_) {}
    }

    final mode = json['paymentMode']?.toString() ?? 'Receipt';
    final vNo = json['voucherNo']?.toString() ?? json['id']?.toString() ?? '';
    final ref = json['referenceNo']?.toString() ?? '';
    final narr = json['narration']?.toString();
    final receiptDisplay = ref.isNotEmpty ? '$vNo • Ref: $ref' : vNo;

    return CollectionHistoryItem(
      date: formattedDate,
      amount: formattedAmt,
      paymentMode: mode,
      receiptNumber: receiptDisplay,
      referenceNo: ref.isNotEmpty ? ref : null,
      narration: narr?.isNotEmpty == true ? narr : null,
      postedToLedger: json['postedToLedger'] != false,
      rawDate: rawDate,
    );
  }
}

/// Model representing a customer allocated to the sales representative.
class CustomerModel {
  final String id;
  final String name;
  final String initials;
  final String location;
  final String state;
  final String outstanding;
  final CustomerStatus status;
  final Color avatarBgColor;
  final String phone;
  final String address;
  final String area;
  final String contactPerson;
  final String gstNumber;
  final String lastCollectionDate;
  final String lastCollectionAmount;
  final bool isActive;
  final List<CollectionHistoryItem> history;
  final List<String> notes;

  static const List<CollectionHistoryItem> defaultSampleHistory = [
    CollectionHistoryItem(
      date: '02 Oct 2026',
      amount: '₹5,000',
      paymentMode: 'UPI (GPay)',
      receiptNumber: 'REC-2026-8812',
    ),
    CollectionHistoryItem(
      date: '24 Sep 2026',
      amount: '₹12,000',
      paymentMode: 'Cash',
      receiptNumber: 'REC-2026-8540',
    ),
    CollectionHistoryItem(
      date: '10 Sep 2026',
      amount: '₹8,500',
      paymentMode: 'Cheque (#40128)',
      receiptNumber: 'REC-2026-8199',
    ),
  ];

  const CustomerModel({
    required this.id,
    required this.name,
    required this.initials,
    required this.location,
    this.state = 'Tamil Nadu',
    required this.outstanding,
    required this.status,
    required this.avatarBgColor,
    required this.phone,
    required this.address,
    required this.area,
    required this.contactPerson,
    this.gstNumber = '33AAAC0.1234F1Z5',
    this.lastCollectionDate = '02 Oct 2026',
    this.lastCollectionAmount = '₹5,000',
    this.isActive = true,
    this.history = const [],
    this.notes = const [
      'Store open after 10:00 AM. Preferred payment mode: UPI.',
      'Cheque cleared on 12 Sep without any delay.',
      'Follow up for balance payment every Monday afternoon.',
    ],
  });

  /// Status badge label text matching reference image
  String get statusText {
    switch (status) {
      case CustomerStatus.paidToday:
        return 'Paid Today';
      case CustomerStatus.pending:
        return 'Pending';
      case CustomerStatus.followUp:
        return 'Follow Up';
    }
  }

  /// Status badge background color
  Color get statusBgColor {
    switch (status) {
      case CustomerStatus.paidToday:
        return const Color(0xFFDCFCE7); // Mint green
      case CustomerStatus.pending:
        return const Color(0xFFFEE2E2); // Soft red/pink
      case CustomerStatus.followUp:
        return const Color(0xFFFFEDD5); // Soft orange/peach
    }
  }

  /// Status badge text color
  Color get statusTextColor {
    switch (status) {
      case CustomerStatus.paidToday:
        return const Color(0xFF16A34A);
      case CustomerStatus.pending:
        return const Color(0xFFEF4444);
      case CustomerStatus.followUp:
        return const Color(0xFFEA580C);
    }
  }

  /// Full location with State
  String get fullLocation => '$location, $state';

  /// Sample mock data directly matching the reference images
  static List<CustomerModel> get sampleCustomers => const [
        CustomerModel(
          id: 'CUST-001',
          name: 'Sri Lakshmi Traders',
          initials: 'SL',
          location: 'Madurai',
          state: 'Tamil Nadu',
          outstanding: '₹18,500',
          status: CustomerStatus.paidToday,
          avatarBgColor: Color(0xFF60A5FA),
          phone: '+91 98765 43210',
          contactPerson: 'Ramesh',
          address: 'No. 12, West Street, Madurai',
          area: 'Madurai',
          gstNumber: '33AAAC0.1234F1Z5',
          lastCollectionDate: '02 Oct 2026',
          lastCollectionAmount: '₹5,000',
          history: defaultSampleHistory,
        ),
        CustomerModel(
          id: 'CUST-002',
          name: 'ABC Plastics',
          initials: 'AP',
          location: 'Madurai',
          state: 'Tamil Nadu',
          outstanding: '₹12,200',
          status: CustomerStatus.pending,
          avatarBgColor: Color(0xFF3B82F6),
          phone: '+91 98422 23456',
          contactPerson: 'Suresh Kumar',
          address: '45, Goods Shed Street, Madurai',
          area: 'Madurai',
          gstNumber: '33AABCP9876K1Z2',
          lastCollectionDate: '28 Sep 2026',
          lastCollectionAmount: '₹8,000',
        ),
        CustomerModel(
          id: 'CUST-003',
          name: 'V.R. Enterprises',
          initials: 'VR',
          location: 'Theni',
          state: 'Tamil Nadu',
          outstanding: '₹25,000',
          status: CustomerStatus.pending,
          avatarBgColor: Color(0xFF0284C7),
          phone: '+91 98423 34567',
          contactPerson: 'V. Rajan',
          address: '8, Main Bazaar Road, Theni',
          area: 'Theni',
          gstNumber: '33AABCV5544R1Z8',
          lastCollectionDate: '22 Sep 2026',
          lastCollectionAmount: '₹10,000',
        ),
        CustomerModel(
          id: 'CUST-004',
          name: 'M.K. Agencies',
          initials: 'MK',
          location: 'Dindigul',
          state: 'Tamil Nadu',
          outstanding: '₹8,750',
          status: CustomerStatus.paidToday,
          avatarBgColor: Color(0xFF34D399),
          phone: '+91 98424 45678',
          contactPerson: 'M. Karuppasamy',
          address: '22, Palani Road, Dindigul',
          area: 'Dindigul',
          gstNumber: '33AABCM3322A1Z4',
          lastCollectionDate: '01 Oct 2026',
          lastCollectionAmount: '₹4,500',
        ),
        CustomerModel(
          id: 'CUST-005',
          name: 'S.P. Traders',
          initials: 'SP',
          location: 'Madurai',
          state: 'Tamil Nadu',
          outstanding: '₹16,300',
          status: CustomerStatus.followUp,
          avatarBgColor: Color(0xFF60A5FA),
          phone: '+91 98425 56789',
          contactPerson: 'P. Shanmugam',
          address: '102, Simmakkal, Madurai',
          area: 'Madurai',
          gstNumber: '33AABCS7711T1Z9',
          lastCollectionDate: '26 Sep 2026',
          lastCollectionAmount: '₹7,000',
        ),
        CustomerModel(
          id: 'CUST-006',
          name: 'R.K. Plastics',
          initials: 'RK',
          location: 'Tirupur',
          state: 'Tamil Nadu',
          outstanding: '₹22,500',
          status: CustomerStatus.pending,
          avatarBgColor: Color(0xFF1D4ED8),
          phone: '+91 98426 67890',
          contactPerson: 'R. Krishnan',
          address: '67, Avinashi Road, Tirupur',
          area: 'Avinashi Road',
          gstNumber: '33AABCR1199P1Z1',
          lastCollectionDate: '19 Sep 2026',
          lastCollectionAmount: '₹6,500',
        ),
        CustomerModel(
          id: 'CUST-007',
          name: 'Murugan Polythene Stores',
          initials: 'MP',
          location: 'Madurai',
          state: 'Tamil Nadu',
          outstanding: '₹24,800',
          status: CustomerStatus.pending,
          avatarBgColor: Color(0xFF0284C7),
          phone: '+91 98427 78901',
          contactPerson: 'M. Murugesan',
          address: '15, South Masi Street, Madurai',
          area: 'South Masi Street',
          gstNumber: '33AABCM8822B1Z6',
          lastCollectionDate: '25 Sep 2026',
          lastCollectionAmount: '₹9,000',
        ),
        CustomerModel(
          id: 'CUST-008',
          name: 'Meenakshi Amman Packaging',
          initials: 'MA',
          location: 'Madurai',
          state: 'Tamil Nadu',
          outstanding: '₹9,400',
          status: CustomerStatus.paidToday,
          avatarBgColor: Color(0xFF34D399),
          phone: '+91 98428 89012',
          contactPerson: 'K. Meenakshi Sundaram',
          address: '38, Goripalayam Main Road, Madurai',
          area: 'Goripalayam',
          gstNumber: '33AABCM4433C1Z8',
          lastCollectionDate: '02 Oct 2026',
          lastCollectionAmount: '₹6,000',
        ),
        CustomerModel(
          id: 'CUST-009',
          name: 'Pandian Enterprises',
          initials: 'PE',
          location: 'Madurai',
          state: 'Tamil Nadu',
          outstanding: '₹31,500',
          status: CustomerStatus.pending,
          avatarBgColor: Color(0xFF3B82F6),
          phone: '+91 98429 90123',
          contactPerson: 'S. Pandian',
          address: '77, Mattuthavani Market Complex, Madurai',
          area: 'Mattuthavani',
          gstNumber: '33AABCP6655D1Z0',
          lastCollectionDate: '18 Sep 2026',
          lastCollectionAmount: '₹15,000',
        ),
        CustomerModel(
          id: 'CUST-010',
          name: 'Balamurugan & Co',
          initials: 'BC',
          location: 'Madurai',
          state: 'Tamil Nadu',
          outstanding: '₹14,200',
          status: CustomerStatus.followUp,
          avatarBgColor: Color(0xFF60A5FA),
          phone: '+91 98430 01234',
          contactPerson: 'B. Balaji',
          address: '10, Periyar Bus Stand Road, Madurai',
          area: 'Periyar',
          gstNumber: '33AABCB2211E1Z3',
          lastCollectionDate: '20 Sep 2026',
          lastCollectionAmount: '₹5,500',
        ),
        CustomerModel(
          id: 'CUST-011',
          name: 'Vaigai Plastics',
          initials: 'VP',
          location: 'Madurai',
          state: 'Tamil Nadu',
          outstanding: '₹19,750',
          status: CustomerStatus.paidToday,
          avatarBgColor: Color(0xFF0284C7),
          phone: '+91 98431 12345',
          contactPerson: 'V. Veeramani',
          address: '52, Sellur Roundana, Madurai',
          area: 'Sellur',
          gstNumber: '33AABCV9988F1Z5',
          lastCollectionDate: '02 Oct 2026',
          lastCollectionAmount: '₹7,200',
        ),
        CustomerModel(
          id: 'CUST-012',
          name: 'Alagar Traders',
          initials: 'AT',
          location: 'Madurai',
          state: 'Tamil Nadu',
          outstanding: '₹8,600',
          status: CustomerStatus.pending,
          avatarBgColor: Color(0xFF1D4ED8),
          phone: '+91 98432 23456',
          contactPerson: 'A. Alagarsamy',
          address: '88, Anna Nagar 80ft Road, Madurai',
          area: 'Anna Nagar',
          gstNumber: '33AABCA3344G1Z7',
          lastCollectionDate: '27 Sep 2026',
          lastCollectionAmount: '₹4,000',
        ),
        CustomerModel(
          id: 'CUST-013',
          name: 'Madurai Super Agencies',
          initials: 'MS',
          location: 'Madurai',
          state: 'Tamil Nadu',
          outstanding: '₹22,100',
          status: CustomerStatus.paidToday,
          avatarBgColor: Color(0xFF34D399),
          phone: '+91 98433 34567',
          contactPerson: 'M. Senthil',
          address: '14, Teppakulam West, Madurai',
          area: 'Teppakulam',
          gstNumber: '33AABCM1122H1Z9',
          lastCollectionDate: '02 Oct 2026',
          lastCollectionAmount: '₹11,000',
        ),
      ];

  /// Real assigned route customers for Sanjay (Dindigul & Salem coverage routes)
  static List<CustomerModel> get sanjayAssignedCustomers => const [
        CustomerModel(
          id: '5845224c-5ecc-470b-852d-5698b9bb3919',
          name: 'Radha plastics',
          initials: 'RP',
          location: 'Dindigul',
          state: 'Tamil Nadu',
          outstanding: '₹25,031.80',
          status: CustomerStatus.pending,
          avatarBgColor: Color(0xFF2563EB),
          phone: '+91 67364 87236',
          contactPerson: 'Radha Plastics rrr',
          address: '2/546 sri rajaganapathi nagar kalaimagal colony, Dindigul, 624303',
          area: 'Dindigul',
          gstNumber: '—',
          lastCollectionDate: '02 Oct 2026',
          lastCollectionAmount: '₹5,000',
        ),
        CustomerModel(
          id: '28f755fa-171a-453d-87ce-a8d0a06b63c0',
          name: 'Vishnu plastics',
          initials: 'VP',
          location: 'Dindigul',
          state: 'Tamil Nadu',
          outstanding: '₹10,725.60',
          status: CustomerStatus.pending,
          avatarBgColor: Color(0xFF0284C7),
          phone: '+91 63298 47239',
          contactPerson: 'Vishnu plastics',
          address: '2/546 sri rajaganapathi nagar kalaimagal colony, Dindigul, 624303',
          area: 'Dindigul',
          gstNumber: '—',
          lastCollectionDate: '28 Sep 2026',
          lastCollectionAmount: '₹4,000',
        ),
        CustomerModel(
          id: '02aa70fd-f403-4d14-a646-041b095f4963',
          name: 'Dindigul 1',
          initials: 'D1',
          location: 'Salem',
          state: 'Tamil Nadu',
          outstanding: '₹2,650',
          status: CustomerStatus.pending,
          avatarBgColor: Color(0xFF7C3AED),
          phone: '',
          contactPerson: 'Dindigul 1',
          address: 'Salem, Tamil Nadu',
          area: 'Salem',
          gstNumber: '—',
          lastCollectionDate: '25 Sep 2026',
          lastCollectionAmount: '₹1,500',
        ),
        CustomerModel(
          id: '7ca67334-ad4a-49de-825a-f6e87322140b',
          name: 'Dindigul 2',
          initials: 'D2',
          location: 'Dindigul',
          state: 'Tamil Nadu',
          outstanding: '₹1,000',
          status: CustomerStatus.pending,
          avatarBgColor: Color(0xFFEA580C),
          phone: '',
          contactPerson: 'Dindigul 2',
          address: 'Dindigul, Tamil Nadu',
          area: 'Dindigul',
          gstNumber: '—',
          lastCollectionDate: '20 Sep 2026',
          lastCollectionAmount: '₹1,000',
        ),
      ];

  /// Factory constructor to parse customer from backend API response: GET /sales-reps/my-customers
  factory CustomerModel.fromApiJson(Map<String, dynamic> json) {
    final rawName = (json['displayName'] ?? json['firmName'] ?? 'Customer').toString();
    final words = rawName.trim().split(RegExp(r'\s+'));
    String init = '';
    if (words.isNotEmpty && words.first.isNotEmpty) {
      init += words.first[0].toUpperCase();
    }
    if (words.length > 1 && words[1].isNotEmpty) {
      init += words[1][0].toUpperCase();
    }
    if (init.isEmpty) init = 'CU';

    final numRaw = json['outstandingAmount'];
    final double amount = (numRaw is num)
        ? numRaw.toDouble()
        : (double.tryParse(numRaw?.toString() ?? '0') ?? 0.0);

    final String formattedAmt;
    if (amount <= 0) {
      formattedAmt = '₹0';
    } else if (amount == amount.truncateToDouble()) {
      formattedAmt = '₹${amount.toInt().toString().replaceAllMapped(RegExp(r'(\d{1,3})(?=(\d{3})+(?!\d))'), (m) => '${m[1]},')}';
    } else {
      formattedAmt = '₹${amount.toStringAsFixed(2)}';
    }

    final city = (json['city']?.toString().trim().isNotEmpty == true)
        ? json['city'].toString().trim()
        : '';

    final state = (json['state']?.toString().trim().isNotEmpty == true)
        ? json['state'].toString().trim()
        : 'Tamil Nadu';

    final addrParts = [
      json['addressLine'],
      json['city'],
      json['pincode'],
    ].where((s) => s != null && s.toString().trim().isNotEmpty).toList();
    final fullAddr = addrParts.isNotEmpty
        ? addrParts.join(', ')
        : (city.isNotEmpty ? '$city, $state' : state);

    return CustomerModel(
      id: (json['id'] ?? json['customerCode'] ?? '').toString(),
      name: rawName,
      initials: init,
      location: city.isNotEmpty ? city : state,
      state: state,
      outstanding: formattedAmt,
      status: amount > 0 ? CustomerStatus.pending : CustomerStatus.paidToday,
      avatarBgColor: _colorForName(rawName),
      phone: json['mobile']?.toString() ?? '',
      address: fullAddr,
      area: city.isNotEmpty ? city : state,
      contactPerson: (json['firmName'] ?? json['displayName'] ?? 'Owner').toString(),
      gstNumber: (json['gstin']?.toString().isNotEmpty == true) ? json['gstin'].toString() : '—',
      lastCollectionDate: '—',
      lastCollectionAmount: '₹0',
      isActive: json['status']?.toString().toLowerCase() != 'inactive',
      history: const [],
      notes: const [],
    );
  }

  static Color _colorForName(String name) {
    const colors = [
      Color(0xFF2563EB),
      Color(0xFF0284C7),
      Color(0xFF059669),
      Color(0xFF7C3AED),
      Color(0xFFEA580C),
      Color(0xFF4F46E5),
    ];
    return colors[name.hashCode.abs() % colors.length];
  }
}
