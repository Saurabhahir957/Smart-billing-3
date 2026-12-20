import { PermissionsAndroid, Platform } from 'react-native';
import TcpSocket from 'react-native-tcp-socket';
import { BleManager, Device } from 'react-native-ble-plx';
import { InvoiceRecord, Product, StoreSettings } from '../types';
import { buildEscPosProductLabels, buildEscPosReceipt, buildEscPosTestPage } from './escposService';
import { systemPrintInvoice, systemPrintProductLabels } from './pdfService';

let bleManager: BleManager | null = null;

function getBleManager(): BleManager {
  if (!bleManager) {
    bleManager = new BleManager();
  }
  return bleManager;
}

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function uint8ToBase64(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;

    const c0 = b0 >> 2;
    const c1 = ((b0 & 0x03) << 4) | (b1 >> 4);
    const c2 = ((b1 & 0x0f) << 2) | (b2 >> 6);
    const c3 = b2 & 0x3f;

    result += BASE64_CHARS[c0] + BASE64_CHARS[c1];
    result += i + 1 < bytes.length ? BASE64_CHARS[c2] : '=';
    result += i + 2 < bytes.length ? BASE64_CHARS[c3] : '=';
  }
  return result;
}

export async function requestBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 31;

  if (apiLevel >= 31) {
    const res = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    ]);
    return (
      res[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] === 'granted' &&
      res[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] === 'granted'
    );
  }

  const loc = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
  );
  return loc === 'granted';
}

export interface BlePrinterInfo {
  id: string;
  name: string;
}

export async function scanBlePrinters(durationMs = 5000): Promise<BlePrinterInfo[]> {
  const granted = await requestBluetoothPermissions();
  if (!granted) {
    throw new Error('Bluetooth permissions were denied.');
  }

  const manager = getBleManager();
  const found = new Map<string, BlePrinterInfo>();

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      manager.stopDeviceScan();
      resolve(Array.from(found.values()));
    }, durationMs);

    manager.startDeviceScan(null, null, (error, device: Device | null) => {
      if (error) {
        clearTimeout(timer);
        manager.stopDeviceScan();
        reject(new Error(error.message));
        return;
      }
      if (device && (device.name || device.localName)) {
        const name = device.name || device.localName || 'BLE Device';
        found.set(device.id, { id: device.id, name });
      }
    });
  });
}

async function sendViaWifi(
  ip: string,
  port: number,
  payload: Uint8Array
): Promise<void> {
  return new Promise((resolve, reject) => {
    const client = TcpSocket.createConnection(
      { host: ip.trim(), port: port || 9100 },
      () => {
        client.write(payload);
        setTimeout(() => {
          client.destroy();
          resolve();
        }, 300);
      }
    );

    client.setTimeout(5000, () => {
      client.destroy();
      reject(new Error('Wi-Fi printer connection timed out.'));
    });

    client.on('error', (err) => {
      client.destroy();
      reject(new Error(err?.message || 'Failed to connect to Wi-Fi printer.'));
    });
  });
}

async function sendViaBle(deviceId: string, payload: Uint8Array): Promise<void> {
  if (!deviceId) {
    throw new Error('No Bluetooth printer selected.');
  }
  const granted = await requestBluetoothPermissions();
  if (!granted) {
    throw new Error('Bluetooth permissions were denied.');
  }

  const manager = getBleManager();
  const device = await manager.connectToDevice(deviceId, { timeout: 7000 });
  await device.discoverAllServicesAndCharacteristics();
  const services = await device.services();

  let targetServiceUuid = '';
  let targetCharUuid = '';
  let withResponse = true;

  for (const svc of services) {
    const chars = await device.characteristicsForService(svc.uuid);
    for (const c of chars) {
      if (c.isWritableWithResponse) {
        targetServiceUuid = svc.uuid;
        targetCharUuid = c.uuid;
        withResponse = true;
        break;
      }
      if (c.isWritableWithoutResponse) {
        targetServiceUuid = svc.uuid;
        targetCharUuid = c.uuid;
        withResponse = false;
        break;
      }
    }
    if (targetCharUuid) break;
  }

  if (!targetServiceUuid || !targetCharUuid) {
    await device.cancelConnection();
    throw new Error('No writable GATT characteristic found on this Bluetooth printer.');
  }

  const chunkSize = 20;
  for (let i = 0; i < payload.length; i += chunkSize) {
    const slice = payload.slice(i, i + chunkSize);
    const b64 = uint8ToBase64(slice);
    if (withResponse) {
      await device.writeCharacteristicWithResponseForService(
        targetServiceUuid,
        targetCharUuid,
        b64
      );
    } else {
      await device.writeCharacteristicWithoutResponseForService(
        targetServiceUuid,
        targetCharUuid,
        b64
      );
    }
  }

  await device.cancelConnection();
}

export async function printInvoice(
  invoice: InvoiceRecord,
  settings: StoreSettings
): Promise<void> {
  if (settings.printerType === 'WIFI') {
    const bytes = buildEscPosReceipt(invoice, settings);
    await sendViaWifi(settings.wifiPrinterIp, settings.wifiPrinterPort, bytes);
    return;
  }

  if (settings.printerType === 'BLUETOOTH') {
    const bytes = buildEscPosReceipt(invoice, settings);
    await sendViaBle(settings.bluetoothDeviceId, bytes);
    return;
  }

  await systemPrintInvoice(invoice, settings);
}

export async function testPrintConnection(settings: StoreSettings): Promise<void> {
  const bytes = buildEscPosTestPage(settings);
  if (settings.printerType === 'WIFI') {
    await sendViaWifi(settings.wifiPrinterIp, settings.wifiPrinterPort, bytes);
    return;
  }
  if (settings.printerType === 'BLUETOOTH') {
    await sendViaBle(settings.bluetoothDeviceId, bytes);
    return;
  }
  throw new Error('Select Wi-Fi or Bluetooth printer first.');
}

export async function printProductLabels(
  product: Product,
  settings: StoreSettings,
  copies = 1
): Promise<void> {
  const safeCopies = Math.max(1, Math.min(100, Math.floor(copies) || 1));
  if (settings.printerType === 'WIFI') {
    if (!settings.wifiPrinterIp.trim()) throw new Error('Configure the Wi-Fi printer IP in Settings.');
    await sendViaWifi(
      settings.wifiPrinterIp,
      settings.wifiPrinterPort,
      buildEscPosProductLabels(product, safeCopies)
    );
    return;
  }
  if (settings.printerType === 'BLUETOOTH') {
    await sendViaBle(
      settings.bluetoothDeviceId,
      buildEscPosProductLabels(product, safeCopies)
    );
    return;
  }
  await systemPrintProductLabels([product], safeCopies);
}
