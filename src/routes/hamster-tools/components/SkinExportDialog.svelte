<script lang="ts">
    import { Dialog, Portal } from "@skeletonlabs/skeleton-svelte";
    import type { ColorSchema } from "../model/colorSchema.svelte.ts";
    import type { Keyboard } from "../model/keyboardLayout.svelte.ts";

    /** 導出選擇結果 */
    interface Selection {
        name: string;
        author: string;
        lightLayout: number;
        lightSchema: number;
        darkLayout: number;
        darkSchema: number;
    }

    interface Props {
        open: boolean;
        colorSchemas: ColorSchema[];
        keyboardLayouts: Keyboard[];
        indexSchema: number;
        indexLayout: number;
        onconfirm: (selection: Selection) => void;
        onclose?: () => void;
    }
    let {
        open = $bindable(),
        colorSchemas,
        keyboardLayouts,
        indexSchema,
        indexLayout,
        onconfirm,
        onclose,
    }: Props = $props();

    let lightLayout = $state(0);
    let lightSchema = $state(0);
    let darkLayout = $state(0);
    let darkSchema = $state(0);
    let name = $state("");
    let author = $state("");

    // 打開時以當前選定項作爲默認值
    $effect(() => {
        if (!open) {
            return;
        }
        lightLayout = indexLayout;
        lightSchema = indexSchema;
        darkLayout = indexLayout;
        darkSchema = indexSchema;
        name = keyboardLayouts[indexLayout]?.name ?? "皮膚";
        author = colorSchemas[indexSchema]?.author ?? "";
    });

    /** 所選佈局是否含有按鍵 */
    let hasKeys = $derived(
        (keyboardLayouts[lightLayout]?.rows.length ?? 0) > 0 && (keyboardLayouts[darkLayout]?.rows.length ?? 0) > 0,
    );

    const selectClass = "preset-outlined hover:preset-tonal h-10 w-[50%] rounded-none rounded-r-md bg-transparent px-2";
    const inputClass = "preset-outlined hover:preset-tonal h-10 w-[50%] rounded-none rounded-r-md px-2";
</script>

<Dialog
    {open}
    onOpenChange={(d) => {
        open = d.open;
        if (!open) onclose?.();
    }}
>
    <Portal>
        <Dialog.Backdrop class="bg-surface-50-950/50 fixed inset-0 z-50" />
        <Dialog.Positioner class="fixed inset-0 z-50 flex items-center justify-center p-4">
            <Dialog.Content class="bg-surface-100-900 card max-h-[85vh] w-full max-w-md overflow-y-auto p-4 shadow-xl">
                <Dialog.Title class="h3 mb-2">導出爲皮膚</Dialog.Title>

                <div class="preset-outlined flex w-full items-center rounded-md p-[0.5px]">
                    <span class="preset-outlined flex h-10 items-center px-2"> 皮膚名稱 </span>
                    <input bind:value={name} placeholder="皮膚" class={inputClass} />
                </div>
                <div class="preset-outlined flex w-full items-center rounded-md p-[0.5px]">
                    <span class="preset-outlined flex h-10 items-center px-2"> 作者 </span>
                    <input bind:value={author} placeholder="佚名" class={inputClass} />
                </div>

                <div class="preset-outlined mt-2 rounded-md p-2">
                    <div class="mb-1 font-bold">亮色</div>
                    <div class="preset-outlined flex w-full items-center rounded-md p-[0.5px]">
                        <span class="preset-outlined flex h-10 items-center px-2"> 佈局 </span>
                        <select bind:value={lightLayout} class={selectClass}>
                            {#each keyboardLayouts as layout, index (layout.id)}
                                <option value={index}>{layout.name}</option>
                            {/each}
                        </select>
                    </div>
                    <div class="preset-outlined flex w-full items-center rounded-md p-[0.5px]">
                        <span class="preset-outlined flex h-10 items-center px-2"> 配色 </span>
                        <select bind:value={lightSchema} class={selectClass}>
                            {#each colorSchemas as schema, index (schema.id)}
                                <option value={index}>{schema.name}</option>
                            {/each}
                        </select>
                    </div>
                </div>

                <div class="preset-outlined mt-2 rounded-md p-2">
                    <div class="mb-1 font-bold">暗色</div>
                    <div class="preset-outlined flex w-full items-center rounded-md p-[0.5px]">
                        <span class="preset-outlined flex h-10 items-center px-2"> 佈局 </span>
                        <select bind:value={darkLayout} class={selectClass}>
                            {#each keyboardLayouts as layout, index (layout.id)}
                                <option value={index}>{layout.name}</option>
                            {/each}
                        </select>
                    </div>
                    <div class="preset-outlined flex w-full items-center rounded-md p-[0.5px]">
                        <span class="preset-outlined flex h-10 items-center px-2"> 配色 </span>
                        <select bind:value={darkSchema} class={selectClass}>
                            {#each colorSchemas as schema, index (schema.id)}
                                <option value={index}>{schema.name}</option>
                            {/each}
                        </select>
                    </div>
                </div>

                {#if !hasKeys}
                    <div class="text-error-500 mt-2">所選佈局沒有按鍵, 無法導出。</div>
                {/if}

                <div class="mt-3 flex justify-end gap-2">
                    <button
                        class="preset-outlined hover:preset-tonal h-10 rounded-md px-4 active:scale-95"
                        onclick={() => {
                            open = false;
                            onclose?.();
                        }}
                    >
                        取消
                    </button>
                    <button
                        disabled={!hasKeys}
                        class="preset-filled hover:preset-tonal h-10 rounded-md px-4 active:scale-95 disabled:opacity-50"
                        onclick={() => {
                            onconfirm({ name, author, lightLayout, lightSchema, darkLayout, darkSchema });
                            open = false;
                        }}
                    >
                        導出
                    </button>
                </div>
            </Dialog.Content>
        </Dialog.Positioner>
    </Portal>
</Dialog>
