import { strToU8, zipSync } from "fflate";

import type { Color, ColorSchema, KeyStyle } from "../model/colorSchema.svelte.ts";
import {
    Action,
    ActionType,
    Direction,
    Key,
    Keyboard,
    KeyboardType,
    ShortCmd,
} from "../model/keyboardLayout.svelte.ts";
import { exportBinaryFile } from "./common";
import { getDateTimeString } from "./format";

/** 預設行高, 與 Preview 保持一致 */
const DEFAULT_ROW_HEIGHT = 56;

/** 未配置字號時的預設值, 與 Preview 保持一致 */
const DEFAULT_FONT_SIZE = 16;

/** 前景字號的導出倍率 (元書的實際渲染比預覽小) */
const FONT_SCALE = 1.5;

/** 短按氣泡樣式 (hintStyle): 尺寸與溢出檢測, 背景/前景沿用按鍵自身樣式 */
function hintStyleExpr(
    background: string,
    foreground: string,
    /** 按鍵寬度佔行寬的比例 (0-1) */
    width: number,
    /** 鍵盤總行數, 決定氣泡高度 (1/rows) */
    rows: number,
): string {
    // 限制下限 0.15, 避免氣泡過窄; 非有限數值時回退
    const safeWidth = Number.isFinite(width) ? Math.max(width, 0.15) : 0.2;
    const widthExpr = `{ percentage: ${safeWidth} }`;
    return (
        `{ size: { width: ${widthExpr}, height: '1/${rows}' }, checkIfOverflowsParentHeight: true, ` +
        `backgroundStyle: ${JSON.stringify(background)}, foregroundStyle: ${JSON.stringify(foreground)} }`
    );
}

/** 全局縮放動畫樣式名 (animation 引用) */
const SCALE_ANIMATION_NAME = "scaleAnimation";

/** 縮放動畫樣式: 按下縮小, 釋放復原 */
const SCALE_ANIMATION_EXPR = `{ animationType: 'scale', isAutoReverse: true, scale: 0.95, pressDuration: 50, releaseDuration: 100 }`;

/** 候選欄的 Cell 樣式: 名稱 → jsonnet 表達式 (候選列表用 type, 其餘用快捷指令動作) */
const CANDIDATES_CELLS: [string, string][] = [
    ["horizontalCandidates", `{ type: 'horizontalCandidates', size: { width: { percentage: 0.9 } } }`],
    [
        "clearPreeditButton",
        `{ action: { shortcut: '#重输' }, backgroundStyle: 'systemButtonBackgroundStyle', foregroundStyle: 'clearPreeditButtonForegroundStyle', animation: ['scaleAnimation'] }`,
    ],
    [
        "expandButton",
        `{ action: { shortcut: '#candidatesBarStateToggle' }, backgroundStyle: 'systemButtonBackgroundStyle', foregroundStyle: 'expandButtonForegroundStyle', size: { width: { percentage: 0.1 } }, animation: ['scaleAnimation'] }`,
    ],
    ["verticalCandidates", `{ type: 'verticalCandidates' }`],
    ["verticalCandidatesHStackStyle", `{ size: { height: { percentage: 0.8 } } }`],
    [
        "verticalPageUpButton",
        `{ action: { shortcut: '#verticalCandidatesPageUp' }, backgroundStyle: 'systemButtonBackgroundStyle', foregroundStyle: 'verticalPageUpButtonForegroundStyle', animation: ['scaleAnimation'] }`,
    ],
    [
        "verticalPageDownButton",
        `{ action: { shortcut: '#verticalCandidatesPageDown' }, backgroundStyle: 'systemButtonBackgroundStyle', foregroundStyle: 'verticalPageDownButtonForegroundStyle', animation: ['scaleAnimation'] }`,
    ],
    [
        "collapseCandidatesButton",
        `{ action: { shortcut: '#candidatesBarStateToggle' }, backgroundStyle: 'systemButtonBackgroundStyle', foregroundStyle: 'collapseCandidatesButtonForegroundStyle', animation: ['scaleAnimation'] }`,
    ],
    [
        "candidateBackspaceButton",
        `{ action: 'backspace', backgroundStyle: 'systemButtonBackgroundStyle', foregroundStyle: 'candidateBackspaceButtonForegroundStyle', animation: ['scaleAnimation'] }`,
    ],
];

/** 元書動作: 字串形式或物件形式 */
type SkinAction = string | { [key: string]: unknown };

/** 快捷指令: 模型枚舉 → 元書 shortcut 值 (僅列出文檔記載者) */
const SHORTCUTS: Partial<Record<ShortCmd, string>> = {
    [ShortCmd.trad]: "#简繁切换",
    [ShortCmd.eng]: "#中英切换",
    [ShortCmd.switcher]: "#RimeSwitcher",
    [ShortCmd.second]: "#次选上屏",
    [ShortCmd.third]: "#三选上屏",
    [ShortCmd.schemas]: "#方案切换",
    [ShortCmd.begin]: "#行首",
    [ShortCmd.end]: "#行尾",
    [ShortCmd.return]: "#换行",
    [ShortCmd.enter]: "#Enter",
    [ShortCmd.clear]: "#重输",
    [ShortCmd.lefthand]: "#左手模式",
    [ShortCmd.righthand]: "#右手模式",
    [ShortCmd.cut]: "#cut",
    [ShortCmd.copy]: "#copy",
    [ShortCmd.paste]: "#paste",
    [ShortCmd.showPhrase]: "#showPhraseView",
    [ShortCmd.showPasteboard]: "#showPasteboardView",
    [ShortCmd.toggleScript]: "#toggleScriptView",
};

/** 快捷指令 → 元書標準動作 (文檔無對應 shortcut 者) */
const STANDARD_ACTIONS: Partial<Record<ShortCmd, string>> = {
    [ShortCmd.left]: "moveCursorBackward",
    [ShortCmd.right]: "moveCursorForward",
    [ShortCmd.close]: "dismissKeyboard",
};

/** 鍵盤類型: 模型枚舉 → 元書 keyboardType */
const KEYBOARD_TYPES: Record<KeyboardType, string> = {
    [KeyboardType.alphabetic]: "alphabetic",
    [KeyboardType.chinese]: "pinyin",
    [KeyboardType.chineseNineGrid]: "pinyin",
    [KeyboardType.classifySymbolic]: "symbolic",
    [KeyboardType.numericNineGrid]: "numeric",
    [KeyboardType.numeric]: "numeric",
    [KeyboardType.symbolic]: "symbolic",
    [KeyboardType.emojis]: "emojis",
    [KeyboardType.custom]: "custom",
};

const SWIPE_UP_INDEX = Object.values(Direction).indexOf(Direction.up);
const SWIPE_DOWN_INDEX = Object.values(Direction).indexOf(Direction.down);

export interface SkinExportOptions {
    name: string;
    author: string;
    lightLayout: Keyboard;
    lightSchema: ColorSchema;
    darkLayout: Keyboard;
    darkSchema: ColorSchema;
    keyStyles: KeyStyle[];
}

/** 顏色轉 `#rrggbb[aa]`; 未設置時返回 undefined */
function colorToHex(color?: Color): string | undefined {
    if (!color || !color.color) {
        return undefined;
    }
    const hex = color.color.toLowerCase();
    const alpha = color.alpha === 0xff ? "" : (color.alpha || 1).toString(16).padStart(2, "0");
    return hex + alpha;
}

/** 取按鍵樣式顏色, 爲空時回退配色方案顏色 */
function pickColor(styleColor: Color | undefined, schemaColor: Color): Color | undefined {
    return styleColor && styleColor.color ? styleColor : schemaColor;
}

/** 動作翻譯: 模型動作 → 元書動作; `undefined` 表示無動作 */
export function toSkinAction(action: Action, processByRIME: boolean): SkinAction | undefined {
    switch (action.type) {
        case ActionType.none:
        case ActionType.characterMargin:
            return undefined;
        case ActionType.character:
            // 不經 Rime 處理時, 改用 symbol 直接上屏
            return processByRIME ? { character: action.text } : { symbol: action.text };
        case ActionType.symbol:
            return { symbol: action.text };
        case ActionType.keyboardType:
            return {
                keyboardType: action.kbd === KeyboardType.custom ? action.text : KEYBOARD_TYPES[action.kbd],
            };
        case ActionType.shortCommand:
            switch (action.cmd) {
                case ShortCmd.sendkeys:
                    return { sendKeys: action.text };
                case ShortCmd.openUrl:
                    return { openURL: action.text };
                default: {
                    const shortcut = SHORTCUTS[action.cmd];
                    if (shortcut) {
                        return { shortcut };
                    }
                    const standard = STANDARD_ACTIONS[action.cmd];
                    if (standard) {
                        return standard;
                    }
                    return undefined;
                }
            }
        default:
            // backspace / enter / shift / tab / space / nextKeyboard
            return action.type;
    }
}

/** 生成 geometry 樣式表達式 */
function geometryExpr(params: {
    normal?: string;
    highlight?: string;
    cornerRadius?: number;
    borderSize?: number;
    borderColor?: string;
    lowerEdge?: string;
    shadow?: string;
    shadowSize?: number;
    /** 按鍵内距, 決定鍵身與其方格區域間的空白 */
    insets?: { top: number; left: number; bottom: number; right: number };
}): string {
    const extra: { [key: string]: unknown } = {};
    if (params.insets) {
        extra.insets = params.insets;
    }
    if (params.cornerRadius && params.cornerRadius > 0) {
        extra.cornerRadius = params.cornerRadius;
    }
    if (params.borderSize && params.borderSize > 0 && params.borderColor) {
        extra.borderSize = params.borderSize;
        extra.normalBorderColor = params.borderColor;
        extra.highlightBorderColor = params.borderColor;
    }
    if (params.lowerEdge) {
        extra.normalLowerEdgeColor = params.lowerEdge;
        extra.highlightLowerEdgeColor = params.lowerEdge;
    }
    if (params.shadow && params.shadowSize && params.shadowSize > 0) {
        extra.normalShadowColor = params.shadow;
        extra.highlightShadowColor = params.shadow;
        extra.shadowRadius = params.shadowSize;
    }
    const args = [JSON.stringify(params.normal ?? ""), JSON.stringify(params.highlight ?? params.normal ?? "")];
    if (Object.keys(extra).length > 0) {
        args.push(JSON.stringify(extra));
    }
    return `geo(${args.join(", ")})`;
}

/** 生成前景樣式表達式 (text / systemImage) */
function foregroundExpr(
    schema: ColorSchema,
    keyStyle: KeyStyle | undefined,
    label: { text: string; sysImage: string },
    action: Action,
    textOverride?: string,
): string {
    const configured = keyStyle && keyStyle.fontSize > 0 ? keyStyle.fontSize : schema.font_size;
    const fontSize = configured > 0 ? configured : DEFAULT_FONT_SIZE;
    const normal = colorToHex(pickColor(keyStyle?.buttonForegroundColor, schema.button_front_color)) ?? "";
    const highlight =
        colorToHex(pickColor(keyStyle?.pressedButtonForegroundColor, schema.button_pressed_front_color)) ?? normal;
    const size = String(fontSize * FONT_SCALE);
    if (label.sysImage) {
        return `sym(${[JSON.stringify(label.sysImage), size, JSON.stringify(normal), JSON.stringify(highlight)].join(", ")})`;
    }
    const text = textOverride ?? (label.text || action.display());
    return `txt(${[JSON.stringify(text), size, JSON.stringify(normal), JSON.stringify(highlight)].join(", ")})`;
}

/** 樣式表: 去重並生成 jsonnet 樣式節點 */
class StyleTable {
    private cache = new Map<string, string>();
    private lines: string[] = [];
    private counter = 0;

    add(cacheKey: string, prefix: string, expr: string): string {
        const cached = this.cache.get(cacheKey);
        if (cached) {
            return cached;
        }
        const name = `${prefix}${this.counter++}`;
        this.cache.set(cacheKey, name);
        this.lines.push(`    ${name}: ${expr},`);
        return name;
    }

    /** 以固定名稱登記樣式 (如全局動畫), 重複登記時忽略 */
    addFixed(name: string, expr: string): string {
        if (this.cache.has(name)) {
            return name;
        }
        this.cache.set(name, name);
        this.lines.push(`    ${name}: ${expr},`);
        return name;
    }

    source(): string {
        return this.lines.join("\n");
    }
}

interface MergedKey {
    key: Key;
    /** 顯式寬度 (0-1); undefined 表示自動均分 */
    width?: number;
    /** 佔位鍵合併後的縮進: width 爲字符鍵佔合併後總寬的比例, alignment 決定字符鍵靠哪側 */
    bounds?: { width: number; alignment: "left" | "right" | "center" };
}

/** 取按鍵寬度百分比 (0-100); 自動寬度或非數值時返回 undefined */
function keyWidth(key: Key, landscape: boolean): number | undefined {
    const auto = landscape ? key.autoLandscape : key.autoWidth;
    if (auto) {
        return undefined;
    }
    // 寬度可能來自使用者輸入而爲非數值 (NaN / 空字串 / 字串), 需統一轉換並校驗
    const value = Number(landscape ? key.landscape : key.width);
    return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** 佔位鍵: 無動作或 characterMargin, 不繪製鍵身 */
function isMarginKey(key: Key): boolean {
    return key.action.type === ActionType.characterMargin || key.action.type === ActionType.none;
}

/** 若爲 a-z 字母鍵則返回其字母, 否則返回 null */
function letterOf(key: Key): string | null {
    if (key.action.type !== ActionType.character) {
        return null;
    }
    return /^[a-z]$/i.test(key.action.text) ? key.action.text : null;
}

/** 取行内自動寬度按鍵的均分寬度 (0-100): 剩餘空間由所有自動寬度的鍵均分 */
function autoKeyWidth(keys: Key[], landscape: boolean): number {
    let explicit = 0;
    let auto = 0;
    for (const key of keys) {
        const width = keyWidth(key, landscape);
        if (width == null) {
            auto++;
        } else {
            explicit += width;
        }
    }
    const share = auto > 0 ? (100 - explicit) / auto : 10;
    return Number.isFinite(share) ? share : 10;
}

/** 將佔位鍵併入相鄰字符鍵, 並在空白側加縮進 */
function mergeRowKeys(keys: Key[], landscape: boolean): MergedKey[] {
    const merged: MergedKey[] = [];
    const autoWidth = autoKeyWidth(keys, landscape);
    /** 左側累計的佔位寛度 */
    let leftMargin = 0;
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (isMarginKey(key)) {
            leftMargin += keyWidth(key, landscape) ?? autoWidth;
            continue;
        }
        // 右側緊鄰的佔位鍵
        let rightMargin = 0;
        let next = i + 1;
        while (next < keys.length && isMarginKey(keys[next])) {
            rightMargin += keyWidth(keys[next], landscape) ?? autoWidth;
            next++;
        }
        const width = keyWidth(key, landscape) ?? autoWidth;
        if (leftMargin === 0 && rightMargin === 0) {
            merged.push({ key, width: keyWidth(key, landscape) });
        } else {
            // 元書的 bounds 描述按鍵可視區域, 佔位寛度由對齊方式留空
            const total = leftMargin + width + rightMargin;
            const alignment = leftMargin > 0 ? (rightMargin > 0 ? "center" : "right") : "left";
            const ratio = total > 0 ? width / total : 1;
            merged.push({
                key,
                width: total,
                bounds: { width: Number((Number.isFinite(ratio) ? ratio : 1).toFixed(6)), alignment },
            });
        }
        leftMargin = 0;
        i = next - 1;
    }
    return merged;
}

interface KeyData {
    name: string;
    action: SkinAction | null;
    /** 大寫狀態動作 (僅 a-z 字母鍵) */
    uppercasedAction: SkinAction | null;
    /** 退格鍵長按重複動作 */
    repeatAction: SkinAction | null;
    width: number | null;
    bounds: { width: number; alignment: string } | null;
    background: string;
    foreground: string;
    /** 大寫狀態前景樣式 (僅 a-z 字母鍵) */
    uppercasedForeground: string | null;
    /** 動畫樣式名數組 */
    animation: string[];
    swipeUp: SkinAction | null;
    swipeDown: SkinAction | null;
    /** 短按氣泡樣式名 (hintStyle) */
    hintStyle: string | null;
    /** 長按符號列表樣式名 (hintSymbolsStyle) */
    hintSymbols: string | null;
}

interface KeyboardData {
    height: number;
    back: string;
    /** 系統按鍵背景色 (候選欄 action 按鈕的默認 bg) */
    buttonBack: string;
    buttonBackPressed: string;
    /** 系統按鍵前景色 (候選欄 action 按鈕的默認 fg) */
    buttonFront: string;
    buttonFrontPressed: string;
    rows: { keys: KeyData[] }[];
}

/** 構建單一佈局 (含豎屏/橫屏與亮/暗) 的中間數據 */
function buildKeyboard(
    layout: Keyboard,
    schema: ColorSchema,
    keyStyleMap: Map<string, KeyStyle>,
    mode: "light" | "dark",
    landscape: boolean,
    styles: StyleTable,
    warnings: Set<string>,
): KeyboardData {
    const height = layout.rows.reduce((sum, row) => {
        const rowHeight = landscape ? row.landscapeHeight || row.rowHeight : row.rowHeight;
        return sum + (rowHeight || DEFAULT_ROW_HEIGHT);
    }, 0);

    const buttonInsets = layout.buttonInsets;
    const [left, bottom, top, right] = buttonInsets.expr
        ? buttonInsets.insets
        : [buttonInsets.value, buttonInsets.value, buttonInsets.value, buttonInsets.value];
    // 按鍵内距作爲鍵背景樣式的 insets, 元書沒有鍵盤級别的按鍵内距
    const insets = { top, left, bottom, right };
    const insetsKey = `${top},${left},${bottom},${right}`;

    // 全局縮放動畫, 所有按鍵共用
    styles.addFixed(SCALE_ANIMATION_NAME, SCALE_ANIMATION_EXPR);

    const rowCount = layout.rows.length;
    const rows = layout.rows.map((row, rowIndex) => {
        const merged = mergeRowKeys(row.keys, landscape);
        // 行内未定義寬度的按鍵均分剩餘空間, 用於補全其 hintStyle 寬度
        const autoWidthPercent = autoKeyWidth(row.keys, landscape);
        const keys = merged.map((item, colIndex) => {
            const key = item.key;
            const name = `k_${rowIndex}_${colIndex}`;
            const styleName = mode === "light" ? key.lightStyle : key.darkStyle;
            const keyStyle = styleName ? keyStyleMap.get(styleName) : undefined;

            const background = styles.add(
                `bg|${mode}|${keyStyle?.name ?? ""}|${insetsKey}`,
                "bg",
                geometryExpr({
                    insets,
                    normal: colorToHex(pickColor(keyStyle?.buttonBackgroundColor, schema.button_back_color)),
                    highlight: colorToHex(
                        pickColor(keyStyle?.pressedButtonBackgroundColor, schema.button_pressed_back_color),
                    ),
                    cornerRadius: keyStyle && keyStyle.cornerRadius >= 0 ? keyStyle.cornerRadius : schema.corner_radius,
                    borderSize: keyStyle && keyStyle.borderSize >= 0 ? keyStyle.borderSize : schema.border_size,
                    borderColor: colorToHex(pickColor(keyStyle?.borderColor, schema.border_color)),
                    lowerEdge: colorToHex(pickColor(keyStyle?.lowerEdgeColor, schema.lower_edge_color)),
                    shadow: colorToHex(pickColor(keyStyle?.shadowColor, schema.shadow_color)),
                    shadowSize: keyStyle && keyStyle.shadowSize >= 0 ? keyStyle.shadowSize : schema.shadow_size,
                }),
            );

            // 標籤文字爲空時回退到動作顯示内容, 兩者都需計入去重鍵, 否則同動作顯示的鍵會共用樣式
            const labelText = key.label.text || key.action.display();
            const foreground = styles.add(
                `fg|${mode}|${keyStyle?.name ?? ""}|${labelText}|${key.label.sysImage}`,
                "fg",
                foregroundExpr(schema, keyStyle, key.label, key.action),
            );

            // 字母鍵需額外提供大寫狀態的前景樣式與動作
            const letter = letterOf(key);
            const uppercasedForeground = letter
                ? styles.add(
                      `fgU|${mode}|${keyStyle?.name ?? ""}|${letter.toUpperCase()}|${key.label.sysImage}`,
                      "fgU",
                      foregroundExpr(schema, keyStyle, key.label, key.action, letter.toUpperCase()),
                  )
                : null;
            const uppercasedAction: SkinAction | null = letter
                ? key.processByRIME
                    ? { character: letter.toUpperCase() }
                    : { symbol: letter.toUpperCase() }
                : null;
            // 退格鍵長按連續刪除
            const repeatAction =
                key.action.type === ActionType.backspace ? (toSkinAction(key.action, key.processByRIME) ?? null) : null;

            const swipeUp = key.swipe[SWIPE_UP_INDEX];
            const swipeDown = key.swipe[SWIPE_DOWN_INDEX];
            if (key.swipe[0].action.type !== ActionType.none || key.swipe[3].action.type !== ActionType.none) {
                warnings.add("左右劃動在元書皮膚中無對應動作, 已忽略。");
            }

            // 每個按鍵單獨定義 hintStyle, 尺寸沿用鍵自身寬度, 背景/前景沿用該鍵自身樣式
            const hintStyle = styles.add(
                `hintStyle|${name}`,
                "bubble",
                hintStyleExpr(background, foreground, (item.width ?? autoWidthPercent) / 100, rowCount),
            );
            // 行內右半邊的按鍵, 長按時預設選中最後一個符號
            const rightHalf = colIndex * 2 >= merged.length;

            return {
                name,
                action: toSkinAction(key.action, key.processByRIME) ?? null,
                uppercasedAction,
                repeatAction,
                width: item.width != null && Number.isFinite(item.width) ? item.width / 100 : null,
                bounds: item.bounds ?? null,
                background,
                foreground,
                uppercasedForeground,
                animation: [SCALE_ANIMATION_NAME],
                swipeUp:
                    swipeUp && swipeUp.action.type !== ActionType.none
                        ? (toSkinAction(swipeUp.action, swipeUp.processByRIME) ?? null)
                        : null,
                swipeDown:
                    swipeDown && swipeDown.action.type !== ActionType.none
                        ? (toSkinAction(swipeDown.action, swipeDown.processByRIME) ?? null)
                        : null,
                hintStyle,
                hintSymbols: buildHintStyles(key, name, schema, keyStyle, mode, styles, rightHalf),
            };
        });
        return { keys };
    });

    return {
        height,
        back: colorToHex(schema.back_color) ?? "",
        buttonBack: colorToHex(schema.button_back_color) ?? "",
        buttonBackPressed: colorToHex(schema.button_pressed_back_color) ?? "",
        buttonFront: colorToHex(schema.button_front_color) ?? "",
        buttonFrontPressed: colorToHex(schema.button_pressed_front_color) ?? "",
        rows,
    };
}

/** 長按動作 → hintSymbolsStyle (元書以長按符號列表表達長按) */
function buildHintStyles(
    key: Key,
    name: string,
    schema: ColorSchema,
    keyStyle: KeyStyle | undefined,
    mode: "light" | "dark",
    styles: StyleTable,
    rightHalf: boolean,
): string | null {
    if (key.callout.length === 0) {
        return null;
    }
    const normal =
        colorToHex(
            pickColor(keyStyle?.actionCalloutSelectedForegroundColor, schema.hilited_callout_foreground_color),
        ) ?? "";
    const symbolNames = key.callout.map((callout, index) => {
        const labelText = callout.label.text || callout.action.display();
        const foreground = styles.add(
            `hintfg|${mode}|${keyStyle?.name ?? ""}|${labelText}|${callout.label.sysImage}|${normal}`,
            "hfg",
            foregroundExpr(schema, keyStyle, callout.label, callout.action),
        );
        const action = toSkinAction(callout.action, key.processByRIME);
        return styles.add(
            `hintsym|${name}|${index}`,
            "hsym",
            `{ foregroundStyle: ${JSON.stringify(foreground)}, action: ${JSON.stringify(action ?? null)} }`,
        );
    });
    const background = styles.add(
        `hintbg|${mode}|${keyStyle?.name ?? ""}`,
        "hbg",
        geometryExpr({
            normal: colorToHex(pickColor(keyStyle?.actionCalloutBackgroundColor, schema.action_callout_back_color)),
            highlight: colorToHex(pickColor(keyStyle?.actionCalloutBackgroundColor, schema.action_callout_back_color)),
        }),
    );
    const selected = styles.add(
        `hintsel|${mode}|${keyStyle?.name ?? ""}`,
        "hsel",
        geometryExpr({
            normal: colorToHex(
                pickColor(keyStyle?.actionCalloutSelectedBackgroundColor, schema.hilited_callout_back_color),
            ),
            highlight: colorToHex(
                pickColor(keyStyle?.actionCalloutSelectedBackgroundColor, schema.hilited_callout_back_color),
            ),
        }),
    );
    const selectedIndex = rightHalf ? symbolNames.length - 1 : 0;
    return styles.add(
        `hint|${name}`,
        "hint",
        `{ symbolStyles: [${symbolNames.map((symbol) => JSON.stringify(symbol)).join(", ")}], ` +
            `backgroundStyle: ${JSON.stringify(background)}, selectedBackgroundStyle: ${JSON.stringify(selected)}, selectedIndex: ${selectedIndex} }`,
    );
}

/** 生成 config.yaml */
function buildConfigYaml(name: string, author: string): string {
    return [
        `name: ${JSON.stringify(name)}`,
        `author: ${JSON.stringify(author)}`,
        "pinyin:",
        "  iPhone:",
        "    portrait: pinyinPortrait",
        "    landscape: pinyinLandscape",
        "  iPad:",
        "    portrait: pinyinPortrait",
        "    landscape: pinyinLandscape",
        "    floating: pinyinPortrait",
        "alphabetic: {}",
        "numeric: {}",
        "symbolic: {}",
        "custom: {}",
        "",
    ].join("\n");
}

/** 生成 main.jsonnet */
function generateSkinJsonnet(
    styles: string,
    lightPortrait: KeyboardData,
    lightLandscape: KeyboardData,
    darkPortrait: KeyboardData,
    darkLandscape: KeyboardData,
): string {
    const header = `// 元書皮膚 - 由 hamster-tools 導出
// 在元書中導入本皮膚後, 運行 main.jsonnet 生成 light/ 與 dark/ 佈局
local geo(normal, highlight, extra={}) =
  { buttonStyleType: 'geometry', normalColor: normal, highlightColor: highlight } + extra;
local txt(text, fontSize, normal, highlight, extra={}) =
  { buttonStyleType: 'text', text: text, normalColor: normal, highlightColor: highlight }
  + (if fontSize > 0 then { fontSize: fontSize } else {}) + extra;
local sym(image, fontSize, normal, highlight, extra={}) =
  { buttonStyleType: 'systemImage', systemImageName: image, normalColor: normal, highlightColor: highlight }
  + (if fontSize > 0 then { fontSize: fontSize } else {}) + extra;

local styles = {
${styles}
};

local layout(data) = [
  { HStack: { subviews: [ { Cell: k.name } for k in row.keys ] } }
  for row in data.rows
];

local buttons(data) = {
  [k.name]:
    { backgroundStyle: k.background, foregroundStyle: k.foreground }
    + (if k.uppercasedForeground != null then { uppercasedStateForegroundStyle: k.uppercasedForeground } else {})
    + (if k.width != null then { size: { width: { percentage: k.width } } } else {})
    + (if k.bounds != null then { bounds: { width: { percentage: k.bounds.width }, alignment: k.bounds.alignment } } else {})
    + (if k.action != null then { action: k.action } else {})
    + (if k.uppercasedAction != null then { uppercasedStateAction: k.uppercasedAction } else {})
    + (if k.repeatAction != null then { repeatAction: k.repeatAction } else {})
    + (if k.animation != null then { animation: k.animation } else {})
    + (if k.swipeUp != null then { swipeUpAction: k.swipeUp } else {})
    + (if k.swipeDown != null then { swipeDownAction: k.swipeDown } else {})
    + (if k.hintStyle != null then { hintStyle: k.hintStyle } else {})
    + (if k.hintSymbols != null then { hintSymbolsStyle: k.hintSymbols } else {})
  for row in data.rows for k in row.keys
};

local keyboard(data) = {
  preeditHeight: 25,
  preeditStyle: { insets: { top: 5, left: 10, bottom: 5, right: 10 } },
  toolbarHeight: 40,
  toolbarStyle: { insets: { top: 5, left: 10, bottom: 5, right: 10 } },
  horizontalCandidatesStyle: { insets: { top: 5, left: 10, bottom: 5, right: 10 } },
  horizontalCandidatesLayout: [
    { HStack: { subviews: [
      { Cell: 'horizontalCandidates' },
      { Cell: 'expandButton' },
    ] } },
  ],
  verticalCandidatesStyle: { insets: { top: 5, left: 10, bottom: 5, right: 10 } },
  verticalCandidatesLayout: [
    { HStack: { style: 'verticalCandidatesHStackStyle', subviews: [
      { Cell: 'verticalCandidates' },
    ] } },
    { HStack: { subviews: [
      { Cell: 'verticalPageUpButton' },
      { Cell: 'verticalPageDownButton' },
      { Cell: 'collapseCandidatesButton' },
      { Cell: 'candidateBackspaceButton' },
    ] } },
  ],
  keyboardHeight: data.height,
  keyboardStyle: { backgroundStyle: 'keyboardBackgroundStyle' },
  keyboardBackgroundStyle: geo(data.back, data.back),
  systemButtonBackgroundStyle: geo(data.buttonBack, data.buttonBackPressed),
  clearPreeditButtonForegroundStyle: sym('xmark.circle', 16, data.buttonFront, data.buttonFrontPressed),
  expandButtonForegroundStyle: sym('chevron.forward', 16, data.buttonFront, data.buttonFrontPressed),
  verticalPageUpButtonForegroundStyle: sym('chevron.up', 16, data.buttonFront, data.buttonFrontPressed),
  verticalPageDownButtonForegroundStyle: sym('chevron.down', 16, data.buttonFront, data.buttonFrontPressed),
  collapseCandidatesButtonForegroundStyle: sym('return', 16, data.buttonFront, data.buttonFrontPressed),
  candidateBackspaceButtonForegroundStyle: sym('delete.left', 16, data.buttonFront, data.buttonFrontPressed),
  keyboardLayout: layout(data),
} + styles + buttons(data);

local lightPortrait = ${JSON.stringify(lightPortrait)};
local lightLandscape = ${JSON.stringify(lightLandscape)};
local darkPortrait = ${JSON.stringify(darkPortrait)};
local darkLandscape = ${JSON.stringify(darkLandscape)};

{
  'light/pinyinPortrait.yaml': std.toString(keyboard(lightPortrait)),
  'light/pinyinLandscape.yaml': std.toString(keyboard(lightLandscape)),
  'dark/pinyinPortrait.yaml': std.toString(keyboard(darkPortrait)),
  'dark/pinyinLandscape.yaml': std.toString(keyboard(darkLandscape)),
}
`;
    return header;
}

/** 將皮膚名轉爲安全的文件名 */
function sanitizeFileName(name: string): string {
    return name.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "") || "skin";
}

/** 生成 zip 內的頂級目錄名: 純 ASCII 名稱直接使用, 否則使用其 base64url 編碼 */
function skinDirectoryName(name: string): string {
    if (/^[\x20-\x7e]*$/.test(name)) {
        return sanitizeFileName(name);
    }
    const bytes = new TextEncoder().encode(name);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    // base64url: 避免 '/' 在 zip 內被當作目錄分隔符
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 皮膚文件內容 */
export interface SkinFiles {
    /** config.yaml 內容 */
    config: string;
    /** main.jsonnet 內容 */
    jsonnet: string;
    /** 導出過程中的提示信息 */
    warnings: string[];
}

/** 生成皮膚文件內容 (config.yaml 與 main.jsonnet) */
export function buildSkinFiles(options: SkinExportOptions): SkinFiles {
    const warnings = new Set<string>();
    const styles = new StyleTable();
    const keyStyleMap = new Map(options.keyStyles.map((style) => [style.name, style]));

    // 候選欄 Cell 樣式 (供 horizontalCandidatesLayout / verticalCandidatesLayout 引用)
    for (const [name, expr] of CANDIDATES_CELLS) {
        styles.addFixed(name, expr);
    }

    const lightPortrait = buildKeyboard(
        options.lightLayout,
        options.lightSchema,
        keyStyleMap,
        "light",
        false,
        styles,
        warnings,
    );
    const lightLandscape = buildKeyboard(
        options.lightLayout,
        options.lightSchema,
        keyStyleMap,
        "light",
        true,
        styles,
        warnings,
    );
    const darkPortrait = buildKeyboard(
        options.darkLayout,
        options.darkSchema,
        keyStyleMap,
        "dark",
        false,
        styles,
        warnings,
    );
    const darkLandscape = buildKeyboard(
        options.darkLayout,
        options.darkSchema,
        keyStyleMap,
        "dark",
        true,
        styles,
        warnings,
    );

    return {
        config: buildConfigYaml(options.name, options.author),
        jsonnet: generateSkinJsonnet(styles.source(), lightPortrait, lightLandscape, darkPortrait, darkLandscape),
        warnings: [...warnings],
    };
}

/** 導出元書皮膚 (jsonnet + zip), 返回提示信息 */
export function exportSkin(options: SkinExportOptions): string[] {
    const files = buildSkinFiles(options);
    const dir = skinDirectoryName(options.name);
    const zip = zipSync(
        {
            [`${dir}/config.yaml`]: strToU8(files.config),
            [`${dir}/jsonnet/main.jsonnet`]: strToU8(files.jsonnet),
        },
        { level: 6 },
    );
    exportBinaryFile(zip, `${sanitizeFileName(options.name)}-${getDateTimeString()}.zip`);
    return files.warnings;
}
