#pragma once

#include <atomic>
#include <chrono>
#include <memory>
#include <mutex>
#include <optional>
#include <shared_mutex>
#include <string>
#include <unordered_map>
#include <vector>

namespace applebatch {

/**
 * Representa uma sessão isolada de um iPhone conectado ao Hub USB-C.
 *
 * Cada dispositivo possui seu próprio mutex operacional (op_mutex), permitindo
 * que múltiplos workers paralelos (ex.: 8 iPhones ativando simultaneamente)
 * operem sem contenção entre si, enquanto chamadas concorrentes direcionadas
 * ao MESMO UDID (ex.: refresh de diagnóstico + ativação) são serializadas com
 * segurança sem colisão de sockets lockdownd/usbmuxd.
 */
struct DeviceSession {
    std::string udid;
    int android_fd = -1;
    int bus_num = 0;
    int dev_addr = 0;
    std::atomic<bool> active{true};
    std::shared_ptr<std::mutex> op_mutex = std::make_shared<std::mutex>();
    std::chrono::steady_clock::time_point registered_at = std::chrono::steady_clock::now();
};

/**
 * Pool thread-safe de sessões multi-dispositivo indexado bidirecionalmente
 * por UDID e File Descriptor (android_fd).
 */
class DeviceSessionRegistry {
public:
    std::shared_ptr<DeviceSession> registerSession(
        const std::string& udid,
        int android_fd,
        int bus_num,
        int dev_addr)
    {
        std::unique_lock lock(registry_mutex_);

        // Se o mesmo UDID reconectou em um novo FD (ex.: reset USB ou troca de porta),
        // invalida o mapeamento do FD anterior.
        auto existing_by_udid = by_udid_.find(udid);
        if (existing_by_udid != by_udid_.end()) {
            existing_by_udid->second->active.store(false, std::memory_order_release);
            by_fd_.erase(existing_by_udid->second->android_fd);
            by_udid_.erase(existing_by_udid);
        }

        // Remove eventual FD reciclado pelo kernel Android
        auto existing_by_fd = by_fd_.find(android_fd);
        if (existing_by_fd != by_fd_.end()) {
            existing_by_fd->second->active.store(false, std::memory_order_release);
            by_udid_.erase(existing_by_fd->second->udid);
            by_fd_.erase(existing_by_fd);
        }

        auto session = std::make_shared<DeviceSession>();
        session->udid = udid;
        session->android_fd = android_fd;
        session->bus_num = bus_num;
        session->dev_addr = dev_addr;
        session->active.store(true, std::memory_order_release);

        by_udid_[udid] = session;
        by_fd_[android_fd] = session;
        return session;
    }

    std::shared_ptr<DeviceSession> findByUdid(const std::string& udid) const
    {
        std::shared_lock lock(registry_mutex_);
        auto it = by_udid_.find(udid);
        if (it == by_udid_.end() || !it->second->active.load(std::memory_order_acquire)) {
            return nullptr;
        }
        return it->second;
    }

    std::shared_ptr<DeviceSession> removeByFd(int android_fd)
    {
        std::unique_lock lock(registry_mutex_);
        auto it = by_fd_.find(android_fd);
        if (it == by_fd_.end()) {
            return nullptr;
        }
        auto session = it->second;
        session->active.store(false, std::memory_order_release);
        by_udid_.erase(session->udid);
        by_fd_.erase(it);
        return session;
    }

    std::vector<std::shared_ptr<DeviceSession>> clearAll()
    {
        std::unique_lock lock(registry_mutex_);
        std::vector<std::shared_ptr<DeviceSession>> removed;
        removed.reserve(by_fd_.size());
        for (auto& [fd, session] : by_fd_) {
            session->active.store(false, std::memory_order_release);
            removed.push_back(session);
        }
        by_fd_.clear();
        by_udid_.clear();
        return removed;
    }

    size_t count() const
    {
        std::shared_lock lock(registry_mutex_);
        return by_udid_.size();
    }

private:
    mutable std::shared_mutex registry_mutex_;
    std::unordered_map<std::string, std::shared_ptr<DeviceSession>> by_udid_;
    std::unordered_map<int, std::shared_ptr<DeviceSession>> by_fd_;
};

} // namespace applebatch
