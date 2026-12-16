#pragma once

#include <atomic>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <functional>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>
#include <unistd.h>

#include <libusb.h>
extern "C" {
#include <lz4frame.h>
}

namespace odin_loke {

struct PitEntry {
    uint32_t binaryType = 0;
    uint32_t deviceType = 0;
    uint32_t id = 0;
    uint32_t attributes = 0;
    uint32_t blockSize = 0;
    uint32_t blockCount = 0;
    std::string partitionName;
    std::string flashFilename;
};

struct OdinFlashItem {
    uint32_t pitId = 0;
    std::string partitionName;
    std::string filePath;
    uint64_t tarOffset = 0;
    uint64_t tarSize = 0;
    bool isLz4 = false;
};

struct OdinProgressState {
    std::mutex mu;
    bool isRunning = false;
    bool finished = false;
    bool success = false;
    int currentIndex = 0;
    int totalPartitions = 0;
    std::string currentPartition;
    double overallProgress = 0.0;
    std::string lastLog;
    std::string errorMessage;
};

inline uint32_t readLe32(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) |
        (static_cast<uint32_t>(p[1]) << 8) |
        (static_cast<uint32_t>(p[2]) << 16) |
        (static_cast<uint32_t>(p[3]) << 24);
}

inline void writeLe32(uint8_t* p, uint32_t v) {
    p[0] = static_cast<uint8_t>(v & 0xFF);
    p[1] = static_cast<uint8_t>((v >> 8) & 0xFF);
    p[2] = static_cast<uint8_t>((v >> 16) & 0xFF);
    p[3] = static_cast<uint8_t>((v >> 24) & 0xFF);
}

inline std::string readCStringFixed(const uint8_t* p, size_t maxLen) {
    size_t len = 0;
    while (len < maxLen && p[len] != 0) ++len;
    return std::string(reinterpret_cast<const char*>(p), len);
}

class OdinUsbSession {
public:
    ~OdinUsbSession() { close(); }

    bool openAndroidFd(int fd, std::string& errOut) {
        struct libusb_init_option opts[1];
        opts[0].option = LIBUSB_OPTION_NO_DEVICE_DISCOVERY;
        if (libusb_init_context(&ctx_, opts, 1) != 0 || !ctx_) {
            errOut = "libusb_init_context falhou";
            return false;
        }
        dupFd_ = dup(fd);
        if (dupFd_ < 0) {
            errOut = "dup(fd) falhou";
            close();
            return false;
        }
        if (libusb_wrap_sys_device(ctx_, static_cast<intptr_t>(dupFd_), &handle_) != 0 || !handle_) {
            errOut = "libusb_wrap_sys_device falhou";
            close();
            return false;
        }

        libusb_device* dev = libusb_get_device(handle_);
        struct libusb_device_descriptor desc {};
        if (libusb_get_device_descriptor(dev, &desc) != 0 || desc.idVendor != 0x04E8) {
            errOut = "Dispositivo não é Samsung (VID != 0x04E8)";
            close();
            return false;
        }
        productId_ = desc.idProduct;

        struct libusb_config_descriptor* cfg = nullptr;
        if (libusb_get_active_config_descriptor(dev, &cfg) != 0 || !cfg) {
            if (libusb_get_config_descriptor(dev, 0, &cfg) != 0 || !cfg) {
                errOut = "Falha ao ler descritor de configuração USB";
                close();
                return false;
            }
        }

        for (uint8_t i = 0; i < cfg->bNumInterfaces; ++i) {
            const auto& alt = cfg->interface[i].altsetting[0];
            if (alt.bInterfaceClass == LIBUSB_CLASS_COMM) {
                ctrlInterface_ = alt.bInterfaceNumber;
            }
            if (alt.bInterfaceClass == LIBUSB_CLASS_DATA || alt.bInterfaceClass == 0xFF) {
                uint8_t inCand = 0, outCand = 0;
                for (uint8_t e = 0; e < alt.bNumEndpoints; ++e) {
                    const auto& ep = alt.endpoint[e];
                    if ((ep.bmAttributes & LIBUSB_TRANSFER_TYPE_MASK) == LIBUSB_TRANSFER_TYPE_BULK) {
                        if (ep.bEndpointAddress & LIBUSB_ENDPOINT_IN) inCand = ep.bEndpointAddress;
                        else outCand = ep.bEndpointAddress;
                    }
                }
                if (inCand && outCand) {
                    dataInterface_ = alt.bInterfaceNumber;
                    epIn_ = inCand;
                    epOut_ = outCand;
                    break;
                }
            }
        }
        libusb_free_config_descriptor(cfg);

        if (dataInterface_ < 0 || !epIn_ || !epOut_) {
            errOut = "Endpoints Bulk do modo Download Samsung não encontrados";
            close();
            return false;
        }

        if (ctrlInterface_ >= 0) {
            libusb_detach_kernel_driver(handle_, ctrlInterface_);
            libusb_claim_interface(handle_, ctrlInterface_);
        }
        libusb_detach_kernel_driver(handle_, dataInterface_);
        if (libusb_claim_interface(handle_, dataInterface_) != 0) {
            errOut = "Falha ao reivindicar interface USB Download Mode";
            close();
            return false;
        }

        // CDC-ACM SET_CONTROL_LINE_STATE (DTR | RTS)
        if (ctrlInterface_ >= 0) {
            libusb_control_transfer(handle_, 0x21, 0x22, 0x03, static_cast<uint16_t>(ctrlInterface_), nullptr, 0, 500);
        }
        return true;
    }

    bool bulkWrite(const uint8_t* data, int len, int timeoutMs = 5000) {
        int sent = 0;
        int rc = libusb_bulk_transfer(handle_, epOut_, const_cast<uint8_t*>(data), len, &sent, timeoutMs);
        return rc == 0 && sent == len;
    }

    int bulkRead(uint8_t* buf, int maxLen, int timeoutMs = 5000) {
        int got = 0;
        int rc = libusb_bulk_transfer(handle_, epIn_, buf, maxLen, &got, timeoutMs);
        if (rc != 0) return -1;
        return got;
    }

    bool handshakeLoke(std::string& errOut) {
        const uint8_t odin[4] = {'O', 'D', 'I', 'N'};
        if (!bulkWrite(odin, 4, 3000)) {
            errOut = "Falha ao enviar handshake 'ODIN'";
            return false;
        }
        uint8_t resp[8] {};
        int n = bulkRead(resp, sizeof(resp), 3000);
        if (n < 4 || std::memcmp(resp, "LOKE", 4) != 0) {
            errOut = "Dispositivo não respondeu 'LOKE' (verifique se está em Download Mode)";
            return false;
        }
        return true;
    }

    bool beginSession(uint32_t& protocolVerOut, std::string& errOut) {
        uint8_t pkt[1024] {};
        writeLe32(pkt + 0, 0x64); // Session command
        writeLe32(pkt + 4, 0x00); // Begin session
        writeLe32(pkt + 8, 0x00030000); // Odin v3/v4
        if (!bulkWrite(pkt, sizeof(pkt), 5000)) {
            errOut = "Falha ao enviar Begin Session (0x64/0x00)";
            return false;
        }
        uint8_t resp[8] {};
        if (bulkRead(resp, 8, 5000) < 8 || readLe32(resp) != 0x64) {
            errOut = "Resposta inválida em Begin Session";
            return false;
        }
        protocolVerOut = readLe32(resp + 4);
        return true;
    }

    bool setPacketSize(uint32_t packetSize) {
        uint8_t pkt[1024] {};
        writeLe32(pkt + 0, 0x64);
        writeLe32(pkt + 4, 0x05); // FilePartSize
        writeLe32(pkt + 8, packetSize);
        if (!bulkWrite(pkt, sizeof(pkt), 5000)) return false;
        uint8_t resp[8] {};
        return bulkRead(resp, 8, 5000) >= 8 && readLe32(resp) == 0x64;
    }

    bool setTotalBytes(uint64_t totalBytes) {
        uint8_t pkt[1024] {};
        writeLe32(pkt + 0, 0x64);
        writeLe32(pkt + 4, 0x02); // TotalBytes
        writeLe32(pkt + 8, static_cast<uint32_t>(totalBytes & 0xFFFFFFFFULL));
        writeLe32(pkt + 12, static_cast<uint32_t>((totalBytes >> 32) & 0xFFFFFFFFULL));
        if (!bulkWrite(pkt, sizeof(pkt), 5000)) return false;
        uint8_t resp[8] {};
        return bulkRead(resp, 8, 5000) >= 8 && readLe32(resp) == 0x64;
    }

    bool downloadPit(std::vector<PitEntry>& outEntries, std::string& errOut) {
        uint8_t pkt[1024] {};
        writeLe32(pkt + 0, 0x65); // PIT command
        writeLe32(pkt + 4, 0x01); // Dump PIT request
        if (!bulkWrite(pkt, sizeof(pkt), 5000)) {
            errOut = "Falha ao solicitar tamanho do PIT (0x65/0x01)";
            return false;
        }
        uint8_t resp[8] {};
        if (bulkRead(resp, 8, 5000) < 8 || readLe32(resp) != 0x65) {
            errOut = "Resposta inválida ao solicitar PIT";
            return false;
        }
        uint32_t pitSize = readLe32(resp + 4);
        if (pitSize == 0 || pitSize > 1024 * 1024) {
            errOut = "Tamanho de PIT inválido (" + std::to_string(pitSize) + " bytes)";
            return false;
        }

        std::vector<uint8_t> pitData;
        pitData.reserve(pitSize);
        uint32_t blockIdx = 0;
        while (pitData.size() < pitSize) {
            std::memset(pkt, 0, sizeof(pkt));
            writeLe32(pkt + 0, 0x65);
            writeLe32(pkt + 4, 0x02); // Get PIT block
            writeLe32(pkt + 8, blockIdx++);
            if (!bulkWrite(pkt, sizeof(pkt), 5000)) {
                errOut = "Falha ao requisitar bloco PIT #" + std::to_string(blockIdx);
                return false;
            }
            uint8_t block[512] {};
            int n = bulkRead(block, 500, 5000);
            if (n <= 0) {
                errOut = "Timeout lendo bloco PIT #" + std::to_string(blockIdx);
                return false;
            }
            size_t toCopy = std::min<size_t>(static_cast<size_t>(n), pitSize - pitData.size());
            pitData.insert(pitData.end(), block, block + toCopy);
        }

        // End PIT transfer (0x65/0x03)
        std::memset(pkt, 0, sizeof(pkt));
        writeLe32(pkt + 0, 0x65);
        writeLe32(pkt + 4, 0x03);
        bulkWrite(pkt, sizeof(pkt), 3000);
        bulkRead(resp, 8, 3000);

        if (pitData.size() < 28 || readLe32(pitData.data()) != 0x12349876) {
            errOut = "Assinatura PIT inválida (esperado 0x12349876)";
            return false;
        }
        uint32_t count = readLe32(pitData.data() + 4);
        outEntries.clear();
        for (uint32_t i = 0; i < count; ++i) {
            size_t off = 28 + static_cast<size_t>(i) * 132;
            if (off + 132 > pitData.size()) break;
            const uint8_t* e = pitData.data() + off;
            PitEntry entry;
            entry.binaryType = readLe32(e + 0);
            entry.deviceType = readLe32(e + 4);
            entry.id = readLe32(e + 8);
            entry.attributes = readLe32(e + 12);
            entry.blockSize = readLe32(e + 20);
            entry.blockCount = readLe32(e + 24);
            entry.partitionName = readCStringFixed(e + 36, 32);
            entry.flashFilename = readCStringFixed(e + 68, 32);
            if (!entry.partitionName.empty()) {
                outEntries.push_back(std::move(entry));
            }
        }
        return true;
    }

    bool rebootDevice(std::string& errOut) {
        uint8_t pkt[1024] {};
        writeLe32(pkt + 0, 0x67); // End session
        writeLe32(pkt + 4, 0x01); // Reboot target
        if (!bulkWrite(pkt, sizeof(pkt), 4000)) {
            errOut = "Falha ao enviar comando Reboot (0x67/0x01)";
            return false;
        }
        uint8_t resp[8] {};
        bulkRead(resp, 8, 2000);
        return true;
    }

    bool flashSinglePartitionStream(
        const OdinFlashItem& item,
        uint32_t seqChunkSize,
        const std::atomic<bool>& cancelFlag,
        const std::function<void(uint64_t bytesSent)>& onChunkSent,
        std::string& errOut)
    {
        std::ifstream ifs(item.filePath, std::ios::binary);
        if (!ifs.is_open()) {
            errOut = "Não foi possível abrir arquivo: " + item.filePath;
            return false;
        }
        ifs.seekg(static_cast<std::streamoff>(item.tarOffset), std::ios::beg);

        constexpr uint32_t kSequencePackets = 30; // ~3.8 MB por sequência Loke
        const uint32_t maxSeqBytes = seqChunkSize * kSequencePackets;
        std::vector<uint8_t> seqBuf;
        seqBuf.reserve(maxSeqBytes);

        auto flushSequence = [&](bool isLastSeq) -> bool {
            if (seqBuf.empty() && !isLastSeq) return true;
            uint8_t pkt[1024] {};
            // 1. FilePartStart (0x66 / 0x00)
            writeLe32(pkt + 0, 0x66);
            writeLe32(pkt + 4, 0x00);
            if (!bulkWrite(pkt, sizeof(pkt), 10000)) {
                errOut = "Falha em FilePartStart (" + item.partitionName + ")";
                return false;
            }
            uint8_t resp[8] {};
            if (bulkRead(resp, 8, 10000) < 8 || readLe32(resp) != 0x66) {
                errOut = "ACK inválido em FilePartStart (" + item.partitionName + ")";
                return false;
            }

            // 2. SequenceBegin (0x66 / 0x02) com tamanho exato da sequência
            std::memset(pkt, 0, sizeof(pkt));
            writeLe32(pkt + 0, 0x66);
            writeLe32(pkt + 4, 0x02);
            writeLe32(pkt + 8, static_cast<uint32_t>(seqBuf.size()));
            if (!bulkWrite(pkt, sizeof(pkt), 10000)) {
                errOut = "Falha em SequenceBegin (" + item.partitionName + ")";
                return false;
            }
            if (bulkRead(resp, 8, 10000) < 8 || readLe32(resp) != 0x66) {
                errOut = "ACK inválido em SequenceBegin (" + item.partitionName + ")";
                return false;
            }

            // 3. Envia blocos de seqChunkSize bytes com ACK a cada bloco
            size_t off = 0;
            while (off < seqBuf.size()) {
                if (cancelFlag.load()) {
                    errOut = "Cancelado pelo operador";
                    return false;
                }
                int chunk = static_cast<int>(std::min<size_t>(seqChunkSize, seqBuf.size() - off));
                if (!bulkWrite(seqBuf.data() + off, chunk, 15000)) {
                    errOut = "Erro USB enviando dados de " + item.partitionName;
                    return false;
                }
                if (bulkRead(resp, 8, 15000) < 8 || readLe32(resp) != 0x66) {
                    errOut = "ACK Loke falhou gravando " + item.partitionName;
                    return false;
                }
                off += static_cast<size_t>(chunk);
                onChunkSent(static_cast<uint64_t>(chunk));
            }

            // 4. EndFilePart (0x66 / 0x03) com pitId + bytes + isEndOfFile
            std::memset(pkt, 0, sizeof(pkt));
            writeLe32(pkt + 0, 0x66);
            writeLe32(pkt + 4, 0x03);
            writeLe32(pkt + 8, 0x00); // destination: AP
            writeLe32(pkt + 12, static_cast<uint32_t>(seqBuf.size()));
            writeLe32(pkt + 16, 0x00); // unknown
            writeLe32(pkt + 20, 0x00); // deviceType (EMMC/UFS)
            writeLe32(pkt + 24, item.pitId);
            writeLe32(pkt + 28, isLastSeq ? 1u : 0u);
            if (!bulkWrite(pkt, sizeof(pkt), 20000)) {
                errOut = "Falha em EndFilePart (" + item.partitionName + ")";
                return false;
            }
            if (bulkRead(resp, 8, 30000) < 8 || readLe32(resp) != 0x66) {
                errOut = "Dispositivo rejeitou partição " + item.partitionName + " (possível SW REV / binário incompatível)";
                return false;
            }

            seqBuf.clear();
            return true;
        };

        uint64_t remaining = item.tarSize;
        if (!item.isLz4) {
            std::vector<uint8_t> inBuf(128 * 1024);
            while (remaining > 0) {
                if (cancelFlag.load()) { errOut = "Cancelado pelo operador"; return false; }
                size_t toRead = static_cast<size_t>(std::min<uint64_t>(inBuf.size(), remaining));
                ifs.read(reinterpret_cast<char*>(inBuf.data()), static_cast<std::streamsize>(toRead));
                std::streamsize got = ifs.gcount();
                if (got <= 0) break;
                remaining -= static_cast<uint64_t>(got);
                seqBuf.insert(seqBuf.end(), inBuf.begin(), inBuf.begin() + got);
                if (seqBuf.size() >= maxSeqBytes) {
                    if (!flushSequence(remaining == 0)) return false;
                }
            }
            if (!seqBuf.empty()) {
                if (!flushSequence(true)) return false;
            }
        } else {
            LZ4F_dctx* dctx = nullptr;
            if (LZ4F_isError(LZ4F_createDecompressionContext(&dctx, LZ4F_VERSION))) {
                errOut = "Falha ao criar contexto LZ4";
                return false;
            }
            std::vector<uint8_t> compBuf(128 * 1024);
            std::vector<uint8_t> outBuf(256 * 1024);
            bool ok = true;
            while (remaining > 0 && ok) {
                if (cancelFlag.load()) { errOut = "Cancelado pelo operador"; ok = false; break; }
                size_t toRead = static_cast<size_t>(std::min<uint64_t>(compBuf.size(), remaining));
                ifs.read(reinterpret_cast<char*>(compBuf.data()), static_cast<std::streamsize>(toRead));
                std::streamsize got = ifs.gcount();
                if (got <= 0) break;
                remaining -= static_cast<uint64_t>(got);

                size_t srcPos = 0;
                size_t srcTotal = static_cast<size_t>(got);
                while (srcPos < srcTotal) {
                    size_t srcSize = srcTotal - srcPos;
                    size_t dstSize = outBuf.size();
                    size_t ret = LZ4F_decompress(dctx, outBuf.data(), &dstSize, compBuf.data() + srcPos, &srcSize, nullptr);
                    if (LZ4F_isError(ret)) {
                        errOut = std::string("Erro descompressão LZ4 em ") + item.partitionName + ": " + LZ4F_getErrorName(ret);
                        ok = false;
                        break;
                    }
                    srcPos += srcSize;
                    if (dstSize > 0) {
                        seqBuf.insert(seqBuf.end(), outBuf.begin(), outBuf.begin() + dstSize);
                        if (seqBuf.size() >= maxSeqBytes) {
                            if (!flushSequence(false)) { ok = false; break; }
                        }
                    }
                    if (srcSize == 0 && dstSize == 0) break;
                }
            }
            LZ4F_freeDecompressionContext(dctx);
            if (!ok) return false;
            if (!seqBuf.empty()) {
                if (!flushSequence(true)) return false;
            }
        }
        return true;
    }

    uint16_t productId() const { return productId_; }

    void close() {
        if (handle_) {
            if (dataInterface_ >= 0) libusb_release_interface(handle_, dataInterface_);
            if (ctrlInterface_ >= 0) libusb_release_interface(handle_, ctrlInterface_);
            libusb_close(handle_);
            handle_ = nullptr;
        }
        if (dupFd_ >= 0) {
            ::close(dupFd_);
            dupFd_ = -1;
        }
        if (ctx_) {
            libusb_exit(ctx_);
            ctx_ = nullptr;
        }
        dataInterface_ = -1;
        ctrlInterface_ = -1;
        epIn_ = 0;
        epOut_ = 0;
    }

private:
    libusb_context* ctx_ = nullptr;
    libusb_device_handle* handle_ = nullptr;
    int dupFd_ = -1;
    int ctrlInterface_ = -1;
    int dataInterface_ = -1;
    uint8_t epIn_ = 0;
    uint8_t epOut_ = 0;
    uint16_t productId_ = 0;
};

} // namespace odin_loke
