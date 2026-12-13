#include <string>

namespace disklens::pairing {

enum class ApprovalStatus {
    Pending,
    Approved,
    Rejected
};

struct ApprovalRecord {
    ApprovalStatus status = ApprovalStatus::Pending;
    std::string device_id;
    std::string credential_payload;
};

ApprovalRecord& getApprovalRecord() {
    static ApprovalRecord record;
    return record;
}

void requestApproval(const std::string& device_id) {
    auto& record = getApprovalRecord();
    record.device_id = device_id;
    record.status = ApprovalStatus::Pending;
    record.credential_payload.clear();
}

bool approvePairing(const std::string& issued_credential) {
    auto& record = getApprovalRecord();
    if (record.device_id.empty() || issued_credential.empty()) {
        return false;
    }
    record.status = ApprovalStatus::Approved;
    record.credential_payload = issued_credential;
    return true;
}

void rejectPairing() {
    auto& record = getApprovalRecord();
    record.status = ApprovalStatus::Rejected;
    record.credential_payload.clear();
}

ApprovalStatus getApprovalStatus() {
    return getApprovalRecord().status;
}

}
