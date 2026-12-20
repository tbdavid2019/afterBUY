import type { ItemCategory, TrackingMode } from './types.ts';

export interface CategoryMeta {
  id: ItemCategory;
  label: string;
  iconName: string;
  color: string;
  bg: string;
}

export const CATEGORIES: Record<ItemCategory, CategoryMeta> = {
  bathroom: { id: 'bathroom', label: '衛浴洗沐', iconName: 'Bath', color: 'text-[var(--app-text)]', bg: 'bg-[var(--app-surface-subtle)] border-[var(--app-border)]' },
  kitchen: { id: 'kitchen', label: '廚房飲食', iconName: 'Utensils', color: 'text-[var(--app-text)]', bg: 'bg-[var(--app-surface-subtle)] border-[var(--app-border)]' },
  skincare: { id: 'skincare', label: '美妝保養', iconName: 'Sparkles', color: 'text-[var(--app-text)]', bg: 'bg-[var(--app-surface-subtle)] border-[var(--app-border)]' },
  medicine: { id: 'medicine', label: '保健醫療', iconName: 'Pill', color: 'text-[var(--app-text)]', bg: 'bg-[var(--app-surface-subtle)] border-[var(--app-border)]' },
  appliances: { id: 'appliances', label: '家電家居', iconName: 'Tv', color: 'text-[var(--app-text)]', bg: 'bg-[var(--app-surface-subtle)] border-[var(--app-border)]' },
  electronics: { id: 'electronics', label: '3C 數位', iconName: 'Laptop', color: 'text-[var(--app-text)]', bg: 'bg-[var(--app-surface-subtle)] border-[var(--app-border)]' },
  clothing: { id: 'clothing', label: '貼身穿戴', iconName: 'Shirt', color: 'text-[var(--app-text)]', bg: 'bg-[var(--app-surface-subtle)] border-[var(--app-border)]' },
  vehicle: { id: 'vehicle', label: '汽機車保養', iconName: 'Car', color: 'text-[var(--app-text)]', bg: 'bg-[var(--app-surface-subtle)] border-[var(--app-border)]' },
  general: { id: 'general', label: '其他生活', iconName: 'Package', color: 'text-[var(--app-text)]', bg: 'bg-[var(--app-surface-subtle)] border-[var(--app-border)]' },
};

export interface ItemPreset {
  id?: string;
  name: string;
  category: ItemCategory;
  trackingMode: TrackingMode;
  cycleDays?: number;
  paoMonths?: number;
  initialQuantity?: number;
  currentQuantity?: number;
  dailyUsage?: number;
  quantityUnit?: string;
  defaultActiveUnits?: number;
  defaultActiveUnitLabels?: string[];
  minStockAlert: number;
  notes?: string;
  imageUrl?: string;
  defaultPrice?: number;
  defaultSpecModel?: string;
}

export const ITEM_PRESETS: ItemPreset[] = [
  { id: 'shampoo', name: '洗髮精 / 洗髮乳', category: 'bathroom', trackingMode: 'cycle', cycleDays: 60, defaultActiveUnits: 2, defaultActiveUnitLabels: ['主臥衛浴', '客用浴室'], minStockAlert: 1, notes: '先以 60 天作為補貨週期，可依浴室數量（如多間浴室各放 1 瓶）與實際用量調整；保存期限請依包裝標示。' },
  { id: 'body-wash', name: '沐浴乳 / 沐浴露', category: 'bathroom', trackingMode: 'cycle', cycleDays: 60, defaultActiveUnits: 2, defaultActiveUnitLabels: ['主臥衛浴', '客用浴室'], minStockAlert: 1, notes: '居家衛浴洗沐常備，可依家中浴室數量設定同時在用罐數，庫存為未拆封備品數。', defaultSpecModel: '1000ml / 瓶', defaultPrice: 280 },
  { id: 'soap-bar', name: '香皂 / 肥皂', category: 'bathroom', trackingMode: 'cycle', cycleDays: 45, defaultActiveUnits: 3, defaultActiveUnitLabels: ['主臥衛浴', '客用浴室', '洗手台'], minStockAlert: 2, notes: '洗手台與各浴室香皂，依洗手間間數設定同時使用塊數，隨時掌控未拆封庫存。', defaultSpecModel: '3入 / 組', defaultPrice: 99 },
  { id: 'costco-fish-oil', name: '好市多 Kirkland 深海魚油膠囊 (150顆)', category: 'medicine', trackingMode: 'quantity', initialQuantity: 150, dailyUsage: 2, quantityUnit: '顆', minStockAlert: 1, notes: '好市多常備 Kirkland 150 粒魚油，每天 2 顆隨餐食用，約 75 天份', defaultSpecModel: '150顆/瓶', defaultPrice: 699 },
  { id: 'tissue-paper', name: '抽取式衛生紙 (120抽/包)', category: 'general', trackingMode: 'quantity', initialQuantity: 120, dailyUsage: 10, quantityUnit: '抽', defaultActiveUnits: 4, defaultActiveUnitLabels: ['客廳', '主臥', '餐桌', '客衛'], minStockAlert: 3, notes: '標準抽取式衛生紙（一包 120 抽）。客廳、房間、餐桌等多處各拆 1 包使用，用完換新從備品扣 1 包。', defaultSpecModel: '120抽 / 包 (24包/串)', defaultPrice: 389 },
  { id: 'tissue-paper-hanging', name: '懸掛式抽取衛生紙 (250抽)', category: 'general', trackingMode: 'quantity', initialQuantity: 250, dailyUsage: 10, quantityUnit: '抽', defaultActiveUnits: 2, defaultActiveUnitLabels: ['客廳壁掛', '衛浴壁掛'], minStockAlert: 2, notes: '新式壁掛/懸掛式抽取衛生紙，單包 250 抽大容量，掛在牆面或廚衛，長效耐抽。', defaultSpecModel: '250抽 / 包', defaultPrice: 199 },
  { id: 'tissue-paper-jumbo', name: '大容量懸掛式抽紙 (1100抽)', category: 'general', trackingMode: 'quantity', initialQuantity: 1100, dailyUsage: 15, quantityUnit: '抽', defaultActiveUnits: 1, defaultActiveUnitLabels: ['客廳懸掛'], minStockAlert: 1, notes: '巨量提掛式抽紙，單包高達 1100 抽，超耐用免頻繁替換，一包可用 2~3 個月。', defaultSpecModel: '1100抽 / 提', defaultPrice: 299 },
  { id: 'liquid-laundry-detergent', name: '瓶裝濃縮洗衣精 (瓶蓋計量)', category: 'kitchen', trackingMode: 'quantity', initialQuantity: 30, dailyUsage: 1, quantityUnit: '蓋', defaultActiveUnits: 1, defaultActiveUnitLabels: ['陽台洗衣機'], minStockAlert: 1, notes: '大瓶裝濃縮洗衣精，每洗一槽約倒 1 瓶蓋（約 50ml），一瓶約可倒 30~40 蓋，用盡開新備品自動扣 1 罐。', defaultSpecModel: '2000ml / 瓶 (約30~40蓋)', defaultPrice: 269 },
  { id: 'garbage-bags', name: '環保抽取垃圾袋', category: 'kitchen', trackingMode: 'quantity', initialQuantity: 50, dailyUsage: 1, quantityUnit: '個', minStockAlert: 2, notes: '居家日用品，中型 20L 環保袋，每天 1 個約 50 天份', defaultSpecModel: '50入/包', defaultPrice: 120 },
  { id: 'laundry-pods', name: '洗衣膠囊 / 洗衣球 (60顆)', category: 'kitchen', trackingMode: 'quantity', initialQuantity: 60, dailyUsage: 1, quantityUnit: '顆', minStockAlert: 1, notes: '洗衣常備耗材，每天 1 顆洗滌使用，約 60 天份', defaultSpecModel: '60顆/盒', defaultPrice: 399 },
  { id: 'dish-soap-refill', name: '洗碗精補充包', category: 'kitchen', trackingMode: 'cycle', cycleDays: 60, minStockAlert: 1, notes: '廚房洗滌常備耗材，約每 2 個月用完補充', defaultSpecModel: '1000ml 補充包', defaultPrice: 139 },
  { id: 'vitamin-c', name: '綜合維他命C / B群', category: 'medicine', trackingMode: 'quantity', initialQuantity: 100, dailyUsage: 1, quantityUnit: '錠', minStockAlert: 1, notes: '每天 1 錠補充日常所需，約 100 天份', defaultSpecModel: '100錠/瓶', defaultPrice: 550 },
  { id: 'contact-lenses-daily', name: '日拋隱形眼鏡', category: 'bathroom', trackingMode: 'quantity', initialQuantity: 30, dailyUsage: 2, quantityUnit: '片', minStockAlert: 1, notes: '一盒 30 片，每天雙眼 2 片約 15 天份', defaultSpecModel: '30片/盒', defaultPrice: 550 },
  { id: 'toothbrush-head', name: '電動牙刷刷頭', category: 'bathroom', trackingMode: 'cycle', cycleDays: 90, minStockAlert: 2, notes: '替換電動牙刷的刷頭；預設 90 天提醒，可依原廠說明與刷毛磨損情形調整。', imageUrl: '/images/items/toothbrush-head.png', defaultPrice: 150 },
  { id: 'manual-toothbrush', name: '普通牙刷', category: 'bathroom', trackingMode: 'cycle', cycleDays: 90, minStockAlert: 2, notes: '手動牙刷，整支更換；預設 90 天提醒，可依刷毛磨損情形提早更換。' },
  { id: 'tongue-brush', name: '舌苔刷', category: 'bathroom', trackingMode: 'cycle', cycleDays: 90, minStockAlert: 1, notes: '清潔舌苔的舌刷；90 天為可調整的提醒週期，請依材質、原廠說明與磨損情形調整。' },
  { id: 'underwear-renew', name: '貼身內褲換新', category: 'clothing', trackingMode: 'cycle', cycleDays: 90, minStockAlert: 3, notes: '衛生專家建議 3~6 個月淘汰換新防細菌滋生', defaultPrice: 200 },
  { id: 'bra-renew', name: '貼身內衣/運動內衣', category: 'clothing', trackingMode: 'cycle', cycleDays: 180, minStockAlert: 2, notes: '定期檢視彈性與支撐力', defaultPrice: 800 },
  { id: 'socks-renew', name: '運動襪/棉襪換新', category: 'clothing', trackingMode: 'cycle', cycleDays: 90, minStockAlert: 3, notes: '襪口鬆脫或腳跟變薄失去避震時換新', defaultPrice: 150 },
  { id: 'helmet-renew', name: '機車安全帽更換', category: 'clothing', trackingMode: 'cycle', cycleDays: 1095, minStockAlert: 1, notes: '交通安全建議 3 年換新，防護發泡材老化', defaultPrice: 1800 },
  { id: 'printer-ink', name: '印表機墨水/碳粉', category: 'electronics', trackingMode: 'cycle', cycleDays: 180, minStockAlert: 1, notes: '定期檢查墨水量防噴頭乾涸', defaultSpecModel: '黑色墨水', defaultPrice: 650 },
  { id: 'dry-battery', name: '3號/4號 乾電池 (AA/AAA)', category: 'electronics', trackingMode: 'cycle', cycleDays: 180, minStockAlert: 4, notes: '常備備用電池，定期檢查防漏液', defaultSpecModel: '3號 (AA)', defaultPrice: 180 },
  { id: 'battery-wall-clock', name: '乾電池 - 掛鐘 / 時鐘', category: 'electronics', trackingMode: 'cycle', cycleDays: 365, defaultActiveUnits: 2, defaultActiveUnitLabels: ['客廳掛鐘', '房間時鐘'], minStockAlert: 4, notes: '定期更換時鐘乾電池，避免沒電漏液腐蝕機芯；建議使用碳鋅電池或高品質鹼性電池。', defaultSpecModel: '3號 (AA) 電池', defaultPrice: 80 },
  { id: 'battery-remote-control', name: '乾電池 - 遙控器', category: 'electronics', trackingMode: 'cycle', cycleDays: 365, defaultActiveUnits: 3, defaultActiveUnitLabels: ['電視遙控器', '冷氣遙控器', '電扇 / 機上盒遙控器'], minStockAlert: 4, notes: '追蹤家中各支遙控器換電池時間，換季不使用的冷氣遙控器記得檢查或取出電池防漏液。', defaultSpecModel: '4號 (AAA) 電池', defaultPrice: 80 },
  { id: 'battery-smart-lock', name: '乾電池 - 電子門鎖', category: 'electronics', trackingMode: 'cycle', cycleDays: 180, defaultActiveUnits: 1, defaultActiveUnitLabels: ['大門電子鎖'], minStockAlert: 8, notes: '電子鎖耗電較高，建議每半年一次整組更換鹼性電池，切勿新舊混用。', defaultSpecModel: '3號 (AA) 鹼性電池 ×4~8', defaultPrice: 200 },
  { id: 'battery-wireless-mouse', name: '乾電池 - 無線滑鼠 / 鍵盤', category: 'electronics', trackingMode: 'cycle', cycleDays: 180, defaultActiveUnits: 2, defaultActiveUnitLabels: ['無線滑鼠', '無線鍵盤'], minStockAlert: 2, notes: '辦公周邊乾電池更換提醒，備品區可常備 3號/4號電池避免工作斷電。', defaultSpecModel: '3號/4號 (AA/AAA)', defaultPrice: 120 },
  { id: 'battery-coin-cell', name: '鈕扣電池 (CR2032)', category: 'electronics', trackingMode: 'cycle', cycleDays: 365, defaultActiveUnits: 2, defaultActiveUnitLabels: ['汽車遙控鑰匙', '體重計 / 主機板'], minStockAlert: 2, notes: '汽車感應鑰匙、電子秤、主機板等常用鈕扣電池，一年定期檢查或預防性更換。', defaultSpecModel: 'CR2032 3V', defaultPrice: 90 },
  { id: 'brita-filter', name: 'Brita 淨水濾芯 (MAXTRA+)', category: 'kitchen', trackingMode: 'cycle', cycleDays: 30, minStockAlert: 2, notes: '建議硬水區域每月定期更換濾芯', imageUrl: '/images/items/water-filter.png', defaultSpecModel: 'MAXTRA+ 全效型', defaultPrice: 220 },
  { id: 'water-filter-pp', name: '淨水器濾芯 (PP棉)', category: 'kitchen', trackingMode: 'cycle', cycleDays: 90, minStockAlert: 1, notes: '第一道前置濾芯，過濾泥沙鐵鏽', imageUrl: '/images/items/water-filter.png', defaultPrice: 150 },
  { id: 'water-filter-carbon', name: '淨水器活性碳濾芯', category: 'kitchen', trackingMode: 'cycle', cycleDays: 180, minStockAlert: 1, notes: '第二道/第三道濾芯，吸附餘氯異味', imageUrl: '/images/items/carbon-filter.png', defaultPrice: 350 },
  { id: 'aircon-filter-clean', name: '冷氣機濾網清洗', category: 'appliances', trackingMode: 'cycle', cycleDays: 30, minStockAlert: 0, notes: '夏季每月水洗濾網，維持冷房效率與節能', imageUrl: '/images/items/aircon-filter.png' },
  { id: 'dish-sponge', name: '洗碗海綿菜瓜布', category: 'kitchen', trackingMode: 'cycle', cycleDays: 30, minStockAlert: 2, notes: '易滋生細菌，衛生專家建議每月換新', imageUrl: '/images/items/dish-sponge.png', defaultPrice: 40 },
  { id: 'contact-lens-solution', name: '隱形眼鏡保養液', category: 'medicine', trackingMode: 'pao', paoMonths: 3, minStockAlert: 1, notes: '開封後 90 天內須用完防感染', imageUrl: '/images/items/contact-lens-solution.png', defaultPrice: 280 },
  { id: 'sunscreen', name: '防曬乳開封保存', category: 'skincare', trackingMode: 'pao', paoMonths: 12, minStockAlert: 1, notes: '開封後 12 個月防曬成分易變質失效', imageUrl: '/images/items/sunscreen.png', defaultPrice: 750 },
  { id: 'face-serum', name: '保濕精華 / 眼霜', category: 'skincare', trackingMode: 'pao', paoMonths: 6, minStockAlert: 1, notes: '活性保養品建議開封 6 個月內使用完畢', defaultPrice: 1200 },
  { id: 'eye-drops', name: '眼藥水開封保存', category: 'medicine', trackingMode: 'pao', paoMonths: 1, minStockAlert: 1, notes: '開封後 1 個月內用畢，防無菌防腐劑失效', imageUrl: '/images/items/eye-drops.png', defaultPrice: 220 },
  { id: 'razor-cartridge', name: '刮鬍刀刀片', category: 'bathroom', trackingMode: 'cycle', cycleDays: 45, minStockAlert: 2, notes: '定期更換保持鋒利衛生與防刮傷皮膚', imageUrl: '/images/items/razor-cartridge.png', defaultPrice: 120 },
  { id: 'hepa-filter', name: '空氣清淨機 HEPA 濾網', category: 'appliances', trackingMode: 'cycle', cycleDays: 365, minStockAlert: 1, notes: '原廠建議一年更換一次維持過濾效能', imageUrl: '/images/items/hepa-filter.png', defaultPrice: 1200 },
  { id: 'dehumidifier-filter', name: '除濕機濾網清潔', category: 'appliances', trackingMode: 'cycle', cycleDays: 30, minStockAlert: 0, notes: '每月水洗維護除濕效能與空氣清新' },
  { id: 'motorcycle-oil', name: '機車機油更換 (1000km)', category: 'vehicle', trackingMode: 'cycle', cycleDays: 90, minStockAlert: 1, notes: '每行駛 1,000 公里或每 3 個月定期換油保養。', defaultSpecModel: '10W-40 / 4T 機油', defaultPrice: 250 },
  { id: 'motorcycle-gear-oil', name: '機車齒輪油更換 (2000km)', category: 'vehicle', trackingMode: 'cycle', cycleDays: 180, minStockAlert: 1, notes: '通常每換 2 次機油順便更換 1 次齒輪油（約 2,000 公里或 6 個月）。', defaultSpecModel: '85W-140 / 120ml', defaultPrice: 80 },
  { id: 'motorcycle-tire', name: '機車輪胎更換', category: 'vehicle', trackingMode: 'cycle', cycleDays: 730, defaultActiveUnits: 2, defaultActiveUnitLabels: ['前輪', '後輪'], minStockAlert: 0, notes: '建議每 2 年或磨至磨耗指示線即更換；平時定期檢查胎紋與胎壓。', defaultPrice: 1400 },
  { id: 'motorcycle-battery', name: '機車電瓶更換', category: 'vehicle', trackingMode: 'cycle', cycleDays: 730, minStockAlert: 0, notes: '一般壽命約 2~3 年；若發動變慢或大燈變暗請提早檢測更換。', defaultSpecModel: '7號 / 5號電瓶', defaultPrice: 900 },
  { id: 'motorcycle-air-filter', name: '機車空氣濾網更換 (5000km)', category: 'vehicle', trackingMode: 'cycle', cycleDays: 365, minStockAlert: 1, notes: '每 5,000 公里或 1 年更換，保持進氣順暢與油耗表現。', defaultPrice: 250 },
  { id: 'motorcycle-brake-pad', name: '機車煞車皮 / 來令片檢查', category: 'vehicle', trackingMode: 'cycle', cycleDays: 365, defaultActiveUnits: 2, defaultActiveUnitLabels: ['前煞車', '後煞車'], minStockAlert: 0, notes: '年度定期檢查煞車皮厚度與碟盤狀態，有異音或制動力下降請即刻更換。', defaultPrice: 500 },
  { id: 'car-oil', name: '汽車機油更換 (5000~10000km)', category: 'vehicle', trackingMode: 'cycle', cycleDays: 180, minStockAlert: 0, notes: '建議每 5,000~10,000 公里或每半年定期保養換機油與機油芯。', defaultSpecModel: '5W-30 / 0W-20 全合成', defaultPrice: 2500 },
  { id: 'car-tire', name: '汽車輪胎更換 / 調胎', category: 'vehicle', trackingMode: 'cycle', cycleDays: 1095, minStockAlert: 0, notes: '建議每 3~5 年更換（胎紋低於 1.6mm 立即換）；每 10,000 公里可進行前後調胎。', defaultPrice: 3500 },
  { id: 'car-battery', name: '汽車電瓶更換', category: 'vehicle', trackingMode: 'cycle', cycleDays: 730, minStockAlert: 0, notes: '一般壽命約 2~3 年；建議定期檢測 CCA 健康度與電壓，避免突然發不動。', defaultSpecModel: 'AGM / EFB / 一般鉛酸', defaultPrice: 3200 },
  { id: 'car-wiper', name: '汽車雨刷片更換', category: 'vehicle', trackingMode: 'cycle', cycleDays: 365, minStockAlert: 1, notes: '台灣多雨與日曬易老化，建議每年更換一次，刷不乾淨或跳動時提前更換。', defaultPrice: 600 },
  { id: 'car-cabin-filter', name: '汽車冷氣濾網更換', category: 'vehicle', trackingMode: 'cycle', cycleDays: 180, minStockAlert: 1, notes: '建議每半年或 10,000 公里更換，維持車室空氣品質與冷氣風量。', defaultPrice: 400 },
  { id: 'car-brake-fluid', name: '汽車煞車油更換', category: 'vehicle', trackingMode: 'cycle', cycleDays: 730, minStockAlert: 0, notes: '煞車油易吸水變質，建議每 2 年或 40,000 公里定期檢測並更換。', defaultSpecModel: 'DOT 4', defaultPrice: 1200 },
  { id: 'wardrobe-dehumidifier', name: '衣櫥除濕盒 / 除濕袋', category: 'general', trackingMode: 'cycle', cycleDays: 60, minStockAlert: 2, notes: '吸水滿飽和時即時替換防衣物發霉', defaultPrice: 65 },
];
