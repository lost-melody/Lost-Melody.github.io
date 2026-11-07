export function exportFile(data: string, filename: string, mimetype: string = "application/yaml") {
    var anchor = document.createElement("a");
    var blob = new Blob([data], {
        type: `${mimetype}; charset=utf-8`,
    });
    var url = window.URL.createObjectURL(blob);
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
}

export function exportBinaryFile(data: Uint8Array, filename: string, mimetype: string = "application/zip") {
    var anchor = document.createElement("a");
    var blob = new Blob([data as BlobPart], { type: mimetype });
    var url = window.URL.createObjectURL(blob);
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
}
