#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const __dirname = path.dirname(new URL(import.meta.url).pathname);

function createZipFile(entries) {
  const buffers = [];
  const centralDir = [];
  let offset = 0;
  
  for (const { name, content } of entries) {
    const nameBuffer = Buffer.from(name, "utf8");
    const contentBuffer = Buffer.from(content, "utf8");
    const compressed = zlib.deflateRawSync(contentBuffer);
    
    const localHeader = Buffer.alloc(30 + nameBuffer.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(contentBuffer.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuffer.copy(localHeader, 30);
    
    const centralEntry = Buffer.alloc(46 + nameBuffer.length);
    centralEntry.writeUInt32LE(0x02014b50, 0);
    centralEntry.writeUInt16LE(20, 4);
    centralEntry.writeUInt16LE(20, 6);
    centralEntry.writeUInt16LE(0, 8);
    centralEntry.writeUInt16LE(8, 10);
    centralEntry.writeUInt16LE(0, 12);
    centralEntry.writeUInt16LE(0, 14);
    centralEntry.writeUInt32LE(0, 16);
    centralEntry.writeUInt32LE(compressed.length, 20);
    centralEntry.writeUInt32LE(contentBuffer.length, 24);
    centralEntry.writeUInt16LE(nameBuffer.length, 28);
    centralEntry.writeUInt16LE(0, 30);
    centralEntry.writeUInt16LE(0, 32);
    centralEntry.writeUInt16LE(0, 34);
    centralEntry.writeUInt16LE(0, 36);
    centralEntry.writeUInt32LE(0, 38);
    centralEntry.writeUInt32LE(offset, 42);
    nameBuffer.copy(centralEntry, 46);
    
    buffers.push(localHeader, compressed);
    centralDir.push(centralEntry);
    offset += localHeader.length + compressed.length;
  }
  
  const centralDirStart = offset;
  const centralDirBuffer = Buffer.concat(centralDir);
  
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(centralDirStart, 16);
  eocd.writeUInt16LE(0, 20);
  
  return Buffer.concat([...buffers, centralDirBuffer, eocd]);
}

function createAsarFile(files) {
  const header = { files: {} };
  const contents = [];
  let offset = 0;
  
  for (const { name, content } of files) {
    const contentBuffer = Buffer.from(content, "utf8");
    header.files[name] = {
      size: contentBuffer.length,
      offset: String(offset)
    };
    contents.push(contentBuffer);
    offset += contentBuffer.length;
  }
  
  const headerJson = JSON.stringify(header);
  const headerBuffer = Buffer.from(headerJson, "utf8");
  
  const pickleSize = 4;
  const jsonSize = headerBuffer.length;
  
  const headerSizeBuffer = Buffer.alloc(16);
  headerSizeBuffer.writeUInt32LE(pickleSize, 0);
  headerSizeBuffer.writeUInt32LE(pickleSize + 4, 4);
  headerSizeBuffer.writeUInt32LE(jsonSize, 8);
  headerSizeBuffer.writeUInt32LE(jsonSize, 12);
  
  return Buffer.concat([headerSizeBuffer, headerBuffer, ...contents]);
}

function createUtf16Binary(strings) {
  const parts = [];
  
  for (const str of strings) {
    parts.push(Buffer.from([0x00, 0x00, 0x00, 0x00]));
    const utf16 = Buffer.alloc(str.length * 2);
    for (let i = 0; i < str.length; i++) {
      utf16.writeUInt16LE(str.charCodeAt(i), i * 2);
    }
    parts.push(utf16);
    parts.push(Buffer.from([0x00, 0x00, 0x00, 0x00]));
  }
  
  const header = Buffer.from("MZ");
  const padding = Buffer.alloc(60);
  
  return Buffer.concat([header, padding, ...parts, Buffer.alloc(100)]);
}

const lsJsCode = `
// License validation for desktop app
async function checkLicense(key) {
  const response = await fetch("https://api.lemonsqueezy.com/v1/licenses/validate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ license_key: key })
  });
  return response.json();
}

function handleWebhook(event) {
  if (event.event_name === "order_created") {
    console.log("New order:", event.data);
  }
}

export { checkLicense, handleWebhook };
`;

const lsConfigJson = `{
  "api": {
    "endpoint": "https://api.lemonsqueezy.com/v1",
    "key": "LEMONSQUEEZY_API_KEY"
  },
  "webhooks": {
    "secret": "LEMONSQUEEZY_WEBHOOK_SECRET"
  }
}`;

const cleanJs = `
export function greet(name) {
  return "Hello, " + name + "!";
}
`;

console.log("Generating artifact fixtures...");

const jarContent = createZipFile([
  { name: "META-INF/MANIFEST.MF", content: "Manifest-Version: 1.0\n" },
  { name: "com/app/License.java", content: `
package com.app;
public class License {
    private static final String API = "https://api.lemonsqueezy.com/v1/licenses/validate";
    public boolean validate(String key) { return true; }
}
` }
]);
fs.writeFileSync(path.join(__dirname, "ls-app.jar"), jarContent);
console.log("Created ls-app.jar");

const asarContent = createAsarFile([
  { name: "index.js", content: lsJsCode },
  { name: "config.json", content: lsConfigJson }
]);
fs.writeFileSync(path.join(__dirname, "app.asar"), asarContent);
console.log("Created app.asar");

const innerZip = createZipFile([
  { name: "license-check.js", content: lsJsCode }
]);

function createZipWithRaw(entries) {
  const buffers = [];
  const centralDir = [];
  let offset = 0;
  
  for (const { name, content, raw } of entries) {
    const nameBuffer = Buffer.from(name, "utf8");
    const contentBuffer = raw ? content : Buffer.from(content, "utf8");
    const compressed = raw ? contentBuffer : zlib.deflateRawSync(contentBuffer);
    const method = raw ? 0 : 8;
    
    const localHeader = Buffer.alloc(30 + nameBuffer.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(contentBuffer.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuffer.copy(localHeader, 30);
    
    const centralEntry = Buffer.alloc(46 + nameBuffer.length);
    centralEntry.writeUInt32LE(0x02014b50, 0);
    centralEntry.writeUInt16LE(20, 4);
    centralEntry.writeUInt16LE(20, 6);
    centralEntry.writeUInt16LE(0, 8);
    centralEntry.writeUInt16LE(method, 10);
    centralEntry.writeUInt16LE(0, 12);
    centralEntry.writeUInt16LE(0, 14);
    centralEntry.writeUInt32LE(0, 16);
    centralEntry.writeUInt32LE(compressed.length, 20);
    centralEntry.writeUInt32LE(contentBuffer.length, 24);
    centralEntry.writeUInt16LE(nameBuffer.length, 28);
    centralEntry.writeUInt16LE(0, 30);
    centralEntry.writeUInt16LE(0, 32);
    centralEntry.writeUInt16LE(0, 34);
    centralEntry.writeUInt16LE(0, 36);
    centralEntry.writeUInt32LE(0, 38);
    centralEntry.writeUInt32LE(offset, 42);
    nameBuffer.copy(centralEntry, 46);
    
    buffers.push(localHeader, compressed);
    centralDir.push(centralEntry);
    offset += localHeader.length + compressed.length;
  }
  
  const centralDirStart = offset;
  const centralDirBuffer = Buffer.concat(centralDir);
  
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(centralDirStart, 16);
  eocd.writeUInt16LE(0, 20);
  
  return Buffer.concat([...buffers, centralDirBuffer, eocd]);
}

const nestedZip = createZipWithRaw([
  { name: "readme.txt", content: "This is a nested archive test" },
  { name: "plugins/inner.zip", content: innerZip, raw: true }
]);
fs.writeFileSync(path.join(__dirname, "nested-package.zip"), nestedZip);
console.log("Created nested-package.zip");

const binaryContent = createUtf16Binary([
  "https://api.lemonsqueezy.com/v1/licenses/validate",
  "LEMONSQUEEZY_API_KEY",
  "order_created"
]);
fs.writeFileSync(path.join(__dirname, "ls-desktop.exe"), binaryContent);
console.log("Created ls-desktop.exe");

const cleanZip = createZipFile([
  { name: "index.js", content: cleanJs },
  { name: "package.json", content: '{"name":"clean-app","version":"1.0.0"}' }
]);
fs.writeFileSync(path.join(__dirname, "clean-app.zip"), cleanZip);
console.log("Created clean-app.zip");

console.log("\nAll fixtures generated successfully!");
