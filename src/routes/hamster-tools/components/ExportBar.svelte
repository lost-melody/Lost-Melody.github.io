<script lang="ts">
    import YAML from "yaml";
    import IconButton from "$lib/components/IconButton.svelte";

    import type { ColorSchema, KeyStyle } from "../model/colorSchema.svelte.ts";
    import type { Keyboard } from "../model/keyboardLayout.svelte.ts";

    import SkinExportDialog from "./SkinExportDialog.svelte";
    import { exportFile } from "../utils/common";
    import { exportSchemas, importSchemas } from "../utils/colorschemas";
    import { exportKeyboards, exportKeyStyles, importKeyboards } from "../utils/keyboardlayouts";
    import { exportSkin } from "../utils/skin";
    import { getDateTimeString } from "../utils/format";
    import { toastError } from "$lib/utils/error";

    interface Props {
        colorSchemas: ColorSchema[];
        keyboardLayouts: Keyboard[];
        keyStyles: KeyStyle[];
        indexSchema: number;
        indexLayout: number;
    }
    let {
        colorSchemas = $bindable(),
        keyboardLayouts = $bindable(),
        keyStyles = $bindable(),
        indexSchema,
        indexLayout,
    }: Props = $props();

    /** 導出爲皮膚對話框開關 */
    let skinDialogOpen = $state(false);

    const timeoutDelay = 2000;
    // copy code
    let colorSchemasCopied = $state(false);
    let keyboardLayoutInlineCopied = $state(false);
    let keyStylesCopied = $state(false);
    const copyColorSchemas = () => {
        colorSchemasCopied = true;
        setTimeout(() => (colorSchemasCopied = false), timeoutDelay);
        navigator.clipboard.writeText(YAML.stringify(exportSchemas(colorSchemas)));
    };
    const copyKeyboardLayouts = () => {
        keyboardLayoutInlineCopied = true;
        setTimeout(() => (keyboardLayoutInlineCopied = false), timeoutDelay);
        navigator.clipboard.writeText(YAML.stringify(exportKeyboards(keyboardLayouts, keyStyles)));
    };
    const copyKeyboardKeyStyles = () => {
        keyStylesCopied = true;
        setTimeout(() => (keyStylesCopied = false), timeoutDelay);
        navigator.clipboard.writeText(YAML.stringify(exportKeyStyles(keyStyles)));
    };
    // export code
    const exportConfigs = () => {
        const expSchemas = exportSchemas(colorSchemas);
        const expLayouts: any = exportKeyboards(keyboardLayouts, keyStyles);
        // const expStyles: any = exportKeyStyles(keyStyles);
        // expLayouts.keyboards = assignKeyStyles(expLayouts.keyboards, expStyles.keyStyle);
        const data = YAML.stringify({
            ...expSchemas,
            // ...expStyles,
            ...expLayouts,
        });
        exportFile(data, `custom_configs-${getDateTimeString()}.yaml`);
    };
    const exportColorSchemas = () => {
        const data = YAML.stringify(exportSchemas(colorSchemas));
        exportFile(data, `custom_color_schemas-${getDateTimeString()}.yaml`);
    };
    const exportKeyboardLayouts = () => {
        const data = YAML.stringify(exportKeyboards(keyboardLayouts, keyStyles));
        exportFile(data, `custom_keyboards-${getDateTimeString()}.yaml`);
    };
    const exportKeyboardKeyStyles = () => {
        const data = YAML.stringify(exportKeyStyles(keyStyles));
        exportFile(data, `custom_key_styles-${getDateTimeString()}.yaml`);
    };
    /** 導出爲元書皮膚 (jsonnet + zip) */
    const exportSkinConfigs = (selection: {
        name: string;
        author: string;
        lightLayout: number;
        lightSchema: number;
        darkLayout: number;
        darkSchema: number;
    }) => {
        try {
            const warnings = exportSkin({
                name: selection.name,
                author: selection.author,
                lightLayout: keyboardLayouts[selection.lightLayout],
                lightSchema: colorSchemas[selection.lightSchema],
                darkLayout: keyboardLayouts[selection.darkLayout],
                darkSchema: colorSchemas[selection.darkSchema],
                keyStyles,
            });
            for (const warning of warnings) {
                toastError(warning);
            }
        } catch (err) {
            toastError(`failed to export skin: ${(err as Error).message}`);
        }
    };
    // import code
    var importFileInput: HTMLInputElement;
    const importYaml = (data: string) => {
        var obj;
        try {
            obj = YAML.parse(data, { maxAliasCount: -1 });
        } catch (err) {
            toastError(`failed to parse file: ${(err as Error).message}`);
            return;
        }
        const schemas = importSchemas(obj);
        if (schemas && schemas.length > 0) colorSchemas = schemas;
        const layouts = importKeyboards(obj);
        if (layouts.keyboardLayouts && layouts.keyboardLayouts.length > 0) keyboardLayouts = layouts.keyboardLayouts;
        if (layouts.keyStyles && layouts.keyStyles.length > 0) keyStyles = layouts.keyStyles;
    };
    const onImportYaml = (event: Event & { currentTarget: EventTarget & HTMLInputElement }) => {
        var input = event.currentTarget;
        if (input.files && input.files.length > 0) {
            for (let file of input.files) {
                let reader = new FileReader();
                reader.onload = () => {
                    importYaml(reader.result as string);
                };
                reader.readAsText(file);
            }
        }
    };
    const onClickImport = () => {
        if (importFileInput) {
            importFileInput.click();
        }
    };

    const classNames =
        "h-8 w-full p-2 gap-2 flex items-center justify-center rounded-md preset-outlined hover:preset-tonal";
</script>

<div class="flex w-full flex-col gap-1">
    <div class="flex gap-1">
        <!-- import -->
        <IconButton title="導入配色或佈局文件" icon="mdi:import" onclick={onClickImport} class={classNames}>
            導入配置
            <div class="h-0 w-0 overflow-hidden">
                <input
                    type="file"
                    name="import_file"
                    bind:this={importFileInput}
                    accept=".yaml,.yml"
                    onchange={onImportYaml}
                />
            </div>
        </IconButton>
        <!-- export -->
        <IconButton
            title="導出配置 (含配色方案, 鍵盤佈局及按鍵樣式)"
            icon="mdi:export"
            onclick={exportConfigs}
            class={classNames}
        >
            導出配置
        </IconButton>
    </div>
    <div class="flex gap-1">
        <IconButton title="導出配色文件" icon="mdi:export" onclick={exportColorSchemas} class={classNames}>
            導出配色
        </IconButton>
        <IconButton title="導出佈局文件" icon="mdi:export" onclick={exportKeyboardLayouts} class={classNames}>
            導出佈局
        </IconButton>
        <IconButton title="導出按鍵樣式表" icon="mdi:export" onclick={exportKeyboardKeyStyles} class={classNames}>
            導出樣式
        </IconButton>
    </div>
    <!-- export as skin -->
    <div class="flex gap-1">
        <IconButton
            title="導出爲元書皮膚 (jsonnet + zip)"
            icon="mdi:tshirt-crew"
            onclick={() => {
                skinDialogOpen = true;
            }}
            class={classNames}
        >
            導出爲皮膚 (alpha)
        </IconButton>
    </div>
    <!-- copy -->
    <div class="flex gap-1">
        <IconButton
            title="複製配色代碼"
            disabled={colorSchemasCopied}
            icon={colorSchemasCopied ? "mdi:check" : "mdi:clipboard"}
            onclick={copyColorSchemas}
            class={classNames}
        >
            複製配色
        </IconButton>
        <IconButton
            title="複制佈局代碼"
            disabled={keyboardLayoutInlineCopied}
            icon={keyboardLayoutInlineCopied ? "mdi:check" : "mdi:clipboard"}
            onclick={copyKeyboardLayouts}
            class={classNames}
        >
            複製佈局
        </IconButton>
        <IconButton
            title="複製按鍵樣式表"
            disabled={keyStylesCopied}
            icon={keyStylesCopied ? "mdi:check" : "mdi:clipboard"}
            onclick={copyKeyboardKeyStyles}
            class={classNames}
        >
            複製樣式
        </IconButton>
    </div>
</div>

<SkinExportDialog
    bind:open={skinDialogOpen}
    {colorSchemas}
    {keyboardLayouts}
    {indexSchema}
    {indexLayout}
    onconfirm={exportSkinConfigs}
/>
