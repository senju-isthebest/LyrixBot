'use strict';

const FEATURE_FLAGS_MANIFEST = [
  {
    key: 'autoresponder',
    label: '💬 الردود التلقائية',
    description: 'يوقف تشغيل كل قواعد الردود التلقائية بهذا السيرفر مؤقتاً — الإعدادات المخزّنة تبقى كما هي.',
    // يُفحص بـ events/messageCreate.js قبل findMatchingResponse
  },
  {
    key: 'birthdays',
    label: '🎂 أعياد الميلاد',
    description: 'يوقف إعلانات أعياد الميلاد اليومية مؤقتاً.',
    // يُفحص بـ utils/birthdayHandler.js
  },
  {
    key: 'starboard',
    label: '⭐ ستاربورد',
    description: 'يوقف رصد التفاعلات وإضافة رسائل جديدة لقناة الستاربورد.',
    // يُفحص بـ utils/starboard.js
  },
  {
    key: 'reaction_roles',
    label: '🎭 رتب التفاعل',
    description: 'يوقف منح/إزالة الرتب عبر رموز التفاعل التعبيرية.',
    // يُفحص بـ events/messageReactionAdd.js
  },
  {
    key: 'confessions',
    label: '🤫 الاعترافات',
    description: 'يوقف قبول اعترافات جديدة مؤقتاً (الأمر يرد برسالة واضحة بدل الفشل الصامت).',
    // يُفحص بـ commands/confess.js
  },
  {
    key: 'rss_relay',
    label: '🔗 تلقيم RSS',
    description: 'يوقف نشر عناصر RSS الجديدة بالقنوات المرتبطة.',
    // يُفحص بـ utils/rssRelay.js
  },
  {
    key: 'stream_watcher',
    label: '🎥 مراقبة البث المباشر',
    description: 'يوقف إعلانات بدء البث المباشر.',
    // يُفحص بـ utils/streamWatcher.js
  },
  {
    key: 'shop',
    label: '🛒 متجر السيرفر',
    description: 'يوقف أمر /shop بالكامل — منتجات وطلبات سابقة تبقى محفوظة كما هي.',
    // يُفحص بـ commands/shop.js
  },
];

const ALL_FEATURE_FLAG_KEYS = FEATURE_FLAGS_MANIFEST.map((f) => f.key);

module.exports = { FEATURE_FLAGS_MANIFEST, ALL_FEATURE_FLAG_KEYS };
