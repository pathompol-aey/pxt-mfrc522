namespace MFRC522 {
    // ---- Register addresses (ตามสเปคชิป MFRC522) ----
    const CommandReg = 0x01
    const ComIEnReg = 0x02
    const ComIrqReg = 0x04
    const ErrorReg = 0x06
    const FIFODataReg = 0x09
    const FIFOLevelReg = 0x0A
    const ControlReg = 0x0C
    const BitFramingReg = 0x0D
    const ModeReg = 0x11
    const TxControlReg = 0x14
    const TxASKReg = 0x15
    const TModeReg = 0x2A
    const TPrescalerReg = 0x2B
    const TReloadRegH = 0x2C
    const TReloadRegL = 0x2D

    // ---- Commands ----
    const PCD_IDLE = 0x00
    const PCD_TRANSCEIVE = 0x0C
    const PCD_RESETPHASE = 0x0F

    const PICC_REQIDL = 0x26
    const PICC_ANTICOLL = 0x93

    let _nss: DigitalPin

    interface CardResult {
        status: boolean
        data: number[]
        bitLen: number
    }

    function csLow(): void {
        pins.digitalWritePin(_nss, 0)
    }
    function csHigh(): void {
        pins.digitalWritePin(_nss, 1)
    }

    function writeReg(reg: number, value: number): void {
        csLow()
        pins.spiWrite((reg << 1) & 0x7E)
        pins.spiWrite(value)
        csHigh()
    }

    function readReg(reg: number): number {
        csLow()
        pins.spiWrite(((reg << 1) & 0x7E) | 0x80)
        let val = pins.spiWrite(0x00)
        csHigh()
        return val
    }

    function setBitMask(reg: number, mask: number): void {
        let cur = readReg(reg)
        writeReg(reg, cur | mask)
    }

    function clearBitMask(reg: number, mask: number): void {
        let cur = readReg(reg)
        writeReg(reg, cur & (~mask))
    }

    function antennaOn(): void {
        let cur = readReg(TxControlReg)
        if ((cur & 0x03) != 0x03) {
            setBitMask(TxControlReg, 0x03)
        }
    }

    function reset(): void {
        writeReg(CommandReg, PCD_RESETPHASE)
    }

    // ฟังก์ชันหลัก: ส่งคำสั่งไปยังบัตรและรับข้อมูลกลับ
    function toCard(command: number, sendData: number[]): CardResult {
        let backData: number[] = []
        let backLen = 0
        let status = false
        let irqEn = 0x00
        let waitIRq = 0x00

        if (command == PCD_TRANSCEIVE) {
            irqEn = 0x77
            waitIRq = 0x30
        }

        writeReg(ComIEnReg, irqEn | 0x80)
        clearBitMask(ComIrqReg, 0x80)
        setBitMask(FIFOLevelReg, 0x80)
        writeReg(CommandReg, PCD_IDLE)

        for (let i = 0; i < sendData.length; i++) {
            writeReg(FIFODataReg, sendData[i])
        }
        writeReg(CommandReg, command)
        if (command == PCD_TRANSCEIVE) {
            setBitMask(BitFramingReg, 0x80)
        }

        let i = 2000
        let n = 0
        while (true) {
            n = readReg(ComIrqReg)
            i--
            if ((n & waitIRq) != 0) break
            if (i == 0) break
        }
        clearBitMask(BitFramingReg, 0x80)

        if (i != 0) {
            if ((readReg(ErrorReg) & 0x1B) == 0x00) {
                status = true
                if (command == PCD_TRANSCEIVE) {
                    let fifoLevel = readReg(FIFOLevelReg)
                    let lastBits = readReg(ControlReg) & 0x07
                    if (lastBits != 0) {
                        backLen = (fifoLevel - 1) * 8 + lastBits
                    } else {
                        backLen = fifoLevel * 8
                    }
                    if (fifoLevel == 0) fifoLevel = 1
                    if (fifoLevel > 16) fifoLevel = 16
                    for (let j = 0; j < fifoLevel; j++) {
                        backData.push(readReg(FIFODataReg))
                    }
                }
            }
        }

        return { status: status, data: backData, bitLen: backLen }
    }

    function request(reqMode: number): CardResult {
        writeReg(BitFramingReg, 0x07)
        let result = toCard(PCD_TRANSCEIVE, [reqMode])
        if (!result.status || result.bitLen != 0x10) {
            result.status = false
        }
        return result
    }

    function anticoll(): CardResult {
        writeReg(BitFramingReg, 0x00)
        let result = toCard(PCD_TRANSCEIVE, [PICC_ANTICOLL, 0x20])
        if (result.status && result.data.length == 5) {
            let checksum = 0
            for (let i = 0; i < 4; i++) checksum = checksum ^ result.data[i]
            if (checksum != result.data[4]) {
                result.status = false
            }
        } else {
            result.status = false
        }
        return result
    }

    function toHexByte(n: number): string {
        let hexChars = "0123456789ABCDEF"
        let high = Math.floor(n / 16)
        let low = n % 16
        return hexChars.charAt(high) + hexChars.charAt(low)
    }

    /**
     * เริ่มต้นโมดูล RFID ต้องเรียกครั้งเดียวตอนเริ่มโปรแกรม
     * @param mosi ขา MOSI
     * @param miso ขา MISO
     * @param sck ขา SCK
     * @param nss ขา NSS / SDA (chip select)
     */
    //% blockId=mfrc522_init block="RFID init MOSI %mosi|MISO %miso|SCK %sck|NSS %nss"
    export function Init(mosi: DigitalPin, miso: DigitalPin, sck: DigitalPin, nss: DigitalPin): void {
        _nss = nss

        pins.spiPins(mosi, miso, sck)
        pins.spiFormat(8, 0)
        pins.spiFrequency(1000000)

        pins.digitalWritePin(_nss, 1)

        reset()
        basic.pause(50)

        writeReg(TModeReg, 0x8D)
        writeReg(TPrescalerReg, 0x3E)
        writeReg(TReloadRegL, 30)
        writeReg(TReloadRegH, 0)
        writeReg(TxASKReg, 0x40)
        writeReg(ModeReg, 0x3D)
        antennaOn()
    }

    /**
     * ตรวจสอบว่ามีบัตรอยู่ใกล้เครื่องอ่านหรือไม่
     * คืนค่า UID เป็น hex string เช่น "63 29 58 14" ถ้าไม่มีบัตรจะคืนค่าว่างเปล่า ""
     * ฟังก์ชันนี้ไม่รอค้าง (non-blocking) เช็คแค่ครั้งเดียวแล้วคืนค่าทันที
     */
    //% blockId=mfrc522_getid block="RFID get card ID"
    export function getID(): string {
        let req = request(PICC_REQIDL)
        if (!req.status) {
            return ""
        }
        let anti = anticoll()
        if (!anti.status) {
            return ""
        }
        let idStr = ""
        for (let i = 0; i < 4; i++) {
            idStr = idStr + toHexByte(anti.data[i])
            if (i < 3) idStr = idStr + " "
        }
        return idStr
    }
}

