package com.samsung.android.sdk.penremote;
public class SpenRemote {
    public static final int FEATURE_TYPE_BUTTON = Stub.v();
    public static final int FEATURE_TYPE_AIR_MOTION = Stub.v();
    public interface ConnectionResultCallback {
        void onSuccess(SpenUnitManager spenUnitManager);
        void onFailure(int cause);
    }
    public interface ConnectionStateChangeListener { void onChange(int state); }
    public static class Error {
        public static final int UNSUPPORTED_DEVICE = Stub.v();
        public static final int CONNECTION_FAILED = Stub.v();
        public static final int UNKNOWN = Stub.v();
    }
    public static class State {
        public static final int CONNECTED = Stub.v();
        public static final int DISCONNECTED = Stub.v();
        public static final int DISCONNECTED_BY_UNKNOWN_REASON = Stub.v();
    }
    public static SpenRemote getInstance() { throw new UnsupportedOperationException("stub"); }
    public boolean isFeatureEnabled(int type) { return false; }
    public int getVersionCode() { return 0; }
    public String getVersionName() { return ""; }
    public void connect(Object context, ConnectionResultCallback listener) {}
    public void setConnectionStateChangeListener(ConnectionStateChangeListener listener) {}
    public void disconnect(Object context) {}
    public boolean isConnected() { return false; }
}
